import { useEffect, useRef, useState } from 'preact/hooks';
import { Button, Callout, EmptyState, SaveStatus } from '@/ui/components/primitives';
import { useToast } from '@/ui/components/toast';
import { IconWand, IconCopy, IconDoc, IconStop } from '@/ui/components/Icon';
import { streamWorker } from '@/lib/messaging/client';
import { estimateCost, formatCost } from '@/lib/ai/cost';
import { modelForTask } from '@/lib/ai/service';
import { configStore } from '@/lib/storage/store';
import { coverLetterRepo, applicationRepo, voiceRepo } from '@/lib/storage/repos';
import { nowIso } from '@/lib/domain/factories';
import type { AppData } from './useAppData';
import type { VoiceProfile } from '@/lib/domain/types';

const AUTOSAVE_MS = 1000;

export function CoverLetterTab({ data }: { data: AppData }) {
  const toast = useToast();
  const { app, jd, resume } = data;
  const [text, setText] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [voices, setVoices] = useState<VoiceProfile[]>([]);
  const [voiceId, setVoiceId] = useState<number | null>(null);
  const [estimate, setEstimate] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'dirty'>('idle');
  const cancelRef = useRef<(() => void) | null>(null);
  // null = adopt the next signature as the saved baseline (mount / letter hydration).
  const lastSaved = useRef<string | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushSave = useRef<(() => void) | null>(null);
  // Our own first save assigns coverLetterId; the resulting re-hydration must not
  // stomp the textarea (whitespace normalization + keystrokes typed meanwhile).
  const skipHydrate = useRef(false);
  // Bridges the id from a just-created letter until reload() delivers it via
  // `app`, so a queued autosave can't create a duplicate row.
  const letterIdRef = useRef<number | null>(null);

  useEffect(() => {
    void voiceRepo.list().then(setVoices);
    if (app?.coverLetterId == null) return;
    if (skipHydrate.current) {
      skipHydrate.current = false;
      return;
    }
    void coverLetterRepo.get(app.coverLetterId).then((c) => {
      if (!c) return;
      lastSaved.current = null;
      setText(c.paragraphs.join('\n\n'));
      setVoiceId(c.voiceProfileId);
    });
  }, [app?.coverLetterId]);

  // Cost hint mirrors ResumeTab: letter input ≈ JD + full résumé, letter-sized completion.
  useEffect(() => {
    if (!jd?.text) return;
    void Promise.all([configStore.getProvider(), configStore.getUi()]).then(([cfg, ui]) => {
      if (!ui.costWarnings) return;
      setEstimate(estimateCost(modelForTask(cfg, 'coverLetter'), jd.text + JSON.stringify(resume), 600));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jd?.text]);

  // Everything the letter persists; autosave keys off this signature.
  const signature = JSON.stringify({ text, voiceId });

  const runSave = async (): Promise<boolean> => {
    if (app?.id == null) return false;
    setSaveState('saving');
    const paragraphs = text
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);
    try {
      const existingId = app.coverLetterId ?? letterIdRef.current;
      const id = await coverLetterRepo.upsert({
        id: existingId ?? undefined,
        applicationId: app.id,
        voiceProfileId: voiceId,
        paragraphs,
        updatedAt: nowIso(),
      });
      await applicationRepo.update(app.id, { coverLetterId: id });
      lastSaved.current = signature;
      if (existingId == null) skipHydrate.current = true;
      // Dexie types the autoincrement key as optional; it's always set at runtime.
      letterIdRef.current = id ?? null;
      data.reload();
      // A change made while this save was in flight stays marked unsaved.
      setSaveState(saveTimer.current == null ? 'saved' : 'dirty');
      return true;
    } catch (e) {
      setSaveState('dirty');
      toast.error(e instanceof Error ? e.message : 'Saving the cover letter failed');
      return false;
    }
  };

  // Autosave the draft once one exists — chunks during streaming are skipped and
  // the finished (or stopped) draft is picked up when `streaming` flips off.
  useEffect(() => {
    if (lastSaved.current === null || lastSaved.current === signature) {
      lastSaved.current = signature;
      return;
    }
    if (app?.id == null || streaming) return;
    // Never create a letter from an empty editor; clearing an existing one still saves.
    if (!text.trim() && app.coverLetterId == null) return;
    setSaveState('dirty');
    if (saveTimer.current != null) clearTimeout(saveTimer.current);
    const run = () => {
      saveTimer.current = null;
      flushSave.current = null;
      void runSave();
    };
    flushSave.current = run;
    saveTimer.current = setTimeout(run, AUTOSAVE_MS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, app?.id, streaming]);

  // Unmounting (e.g. switching tabs) must not drop a pending autosave.
  useEffect(
    () => () => {
      if (saveTimer.current != null) {
        clearTimeout(saveTimer.current);
        flushSave.current?.();
      }
    },
    [],
  );

  if (!jd?.text) {
    return (
      <EmptyState icon={<IconDoc size={30} />} title="No job description yet" hint="Add the JD to generate a tailored cover letter." />
    );
  }

  const generate = () => {
    setText('');
    setStreaming(true);
    setError(null);
    const voiceSample = voices.find((v) => v.id === voiceId)?.sample ?? '';
    const handle = streamWorker(
      {
        type: 'coverLetter',
        scope: { company: app?.company ?? '', role: app?.role ?? '', jobDescription: jd.text, profile: resume, voiceSample },
      },
      (chunk) => setText((t) => t + chunk),
    );
    cancelRef.current = handle.cancel;
    handle.done
      .then(() => toast.success('Draft ready — edit freely.'))
      .catch((e: unknown) => {
        const message = e instanceof Error ? e.message : 'Generation failed';
        setError(message);
        toast.error(message);
      })
      .finally(() => {
        setStreaming(false);
        cancelRef.current = null;
      });
  };

  const stop = () => {
    // cancel() disconnects our own port, which never fires a local onDisconnect,
    // so `done` may never settle — reset the streaming UI here.
    cancelRef.current?.();
    cancelRef.current = null;
    setStreaming(false);
  };

  const copy = async () => {
    await navigator.clipboard.writeText(text);
    toast.success('Copied.');
  };

  return (
    <div data-testid="application-cover-letter-tab">
      <div class="spread wrap" style={{ marginBottom: 14, gap: 10 }} data-testid="application-cover-letter-actions">
        <div class="row wrap" style={{ gap: 8 }} data-testid="application-cover-letter-generate-actions">
          {streaming ? (
            <Button variant="danger" onClick={stop} data-testid="application-cover-letter-stop">
              <IconStop size={14} /> Stop
            </Button>
          ) : (
            <>
              <Button variant="primary" onClick={generate} data-testid="application-cover-letter-generate">
                <IconWand size={15} /> {text ? 'Regenerate' : 'Generate draft'}
              </Button>
              {estimate != null && (
                <span class="hint" data-testid="application-cover-letter-estimate">
                  ~{formatCost(estimate)}
                </span>
              )}
            </>
          )}
          {voices.length > 0 && (
            <select
              class="select"
              style={{ width: 'auto' }}
              value={voiceId ?? ''}
              onChange={(e) => setVoiceId(e.currentTarget.value ? Number(e.currentTarget.value) : null)}
              data-testid="application-cover-letter-voice"
            >
              <option value="">Default voice</option>
              {voices.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          )}
        </div>
        {text && !streaming && (
          <div class="row wrap" style={{ gap: 6 }} data-testid="application-cover-letter-document-actions">
            <SaveStatus state={saveState} />
            <Button size="sm" variant="ghost" onClick={copy} data-testid="application-cover-letter-copy">
              <IconCopy size={14} /> Copy
            </Button>
          </div>
        )}
      </div>

      {error && !streaming && (
        <div style={{ marginBottom: 14 }} data-testid="application-cover-letter-error">
          <Callout
            tone="danger"
            title="Generation failed"
            action={
              <Button size="sm" onClick={generate} data-testid="application-cover-letter-retry">
                Retry
              </Button>
            }
          >
            {error}
          </Callout>
        </div>
      )}

      {!text && !streaming ? (
        <EmptyState
          icon={<IconWand size={30} />}
          title="No cover letter yet"
          hint="Generate a tailored first draft from your résumé, the JD, and your saved voice."
        />
      ) : (
        <textarea
          class="textarea"
          style={{ minHeight: 420, lineHeight: 1.7, fontSize: 'var(--fs-md)' }}
          value={text}
          onInput={(e) => setText(e.currentTarget.value)}
          placeholder="Your cover letter…"
          data-testid="application-cover-letter-editor"
        />
      )}
      {streaming && (
        <div class="hint pulse" style={{ marginTop: 8 }} data-testid="application-cover-letter-streaming">
          Writing…
        </div>
      )}
    </div>
  );
}

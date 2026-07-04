import { useEffect, useRef, useState } from 'preact/hooks';
import { Button, Badge, Field, Callout, ConfirmDialog, Menu, SaveStatus, Skeleton } from '@/ui/components/primitives';
import { useToast } from '@/ui/components/toast';
import { IconWand, IconCheck, IconCopy, IconDownload, IconX, IconDoc, IconPencil, IconEye, IconPlus } from '@/ui/components/Icon';
import { useLiveQuery } from '@/ui/hooks/useLiveQuery';
import { callWorker } from '@/lib/messaging/client';
import { estimateCost, formatCost } from '@/lib/ai/cost';
import { modelForTask } from '@/lib/ai/service';
import { configStore } from '@/lib/storage/store';
import { resumeRepo, applicationRepo } from '@/lib/storage/repos';
import { masterForPrompt, applyDiffs } from '@/lib/resume/render';
import { nowIso, pickDocument } from '@/lib/domain/factories';
import { ResumeEditor, ResumePreview, useResumeExport } from '@/ui/components/resume';
import type { AppData } from './useAppData';
import type { ResumeDiff, ResumeDocument } from '@/lib/domain/types';

const AUTOSAVE_MS = 800;

export function ResumeTab({ data }: { data: AppData }) {
  const toast = useToast();
  const { app, jd, resume } = data;
  const masters = useLiveQuery(() => resumeRepo.listMasters(), [], []);
  const [diffs, setDiffs] = useState<ResumeDiff[]>([]);
  const [keywords, setKeywords] = useState<string[]>([]);
  const [editedDocument, setEditedDocument] = useState<ResumeDocument | null>(null);
  const [resumeName, setResumeName] = useState(defaultResumeName(app?.company, app?.role));
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [estimate, setEstimate] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmRetailor, setConfirmRetailor] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'dirty'>('idle');
  // 0 = derive from the default résumé; otherwise the id of a chosen master résumé.
  const [masterId, setMasterId] = useState<number>(0);
  const [masterDoc, setMasterDoc] = useState<ResumeDocument | null>(null);
  // null = adopt the next signature as the saved baseline (mount / overlay hydration).
  const lastSaved = useRef<string | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushSave = useRef<(() => void) | null>(null);
  // Our own first save assigns resumeOverlayId; the resulting re-hydration must
  // not stomp changes made while that save was in flight.
  const skipHydrate = useRef(false);
  // Bridges the id from a just-created overlay until reload() delivers it via
  // `app`, so a queued autosave can't create a duplicate row.
  const overlayIdRef = useRef<number | null>(null);

  // Load this application's saved overlay (base choice + tailoring + manual edits).
  useEffect(() => {
    if (app?.resumeOverlayId == null) return;
    if (skipHydrate.current) {
      skipHydrate.current = false;
      return;
    }
    void resumeRepo.getOverlay(app.resumeOverlayId).then((o) => {
      if (!o) return;
      lastSaved.current = null;
      setDiffs(o.diffs);
      setKeywords(o.emphasizedKeywords);
      setEditedDocument(o.editedDocument ?? null);
      setResumeName(normalizeResumeName(o.name, defaultResumeName(app.company, app.role)));
      setMasterId(o.masterId ?? 0);
    });
  }, [app?.company, app?.resumeOverlayId, app?.role]);

  // Load the chosen base résumé (a saved master) when one is selected.
  useEffect(() => {
    if (masterId <= 0) {
      setMasterDoc(null);
      return;
    }
    void resumeRepo.getMaster(masterId).then((m) => setMasterDoc(m ? pickDocument(m) : null));
  }, [masterId]);

  const defaultDoc = pickDocument(resume);
  const base = masterId > 0 ? (masterDoc ?? defaultDoc) : defaultDoc;
  // The résumé we render/export: a manual edit wins; otherwise base + accepted diffs.
  const effective = editedDocument ?? applyDiffs(base, diffs);
  const displayResumeName = normalizeResumeName(resumeName, defaultResumeName(app?.company, app?.role));

  useEffect(() => {
    if (!jd?.text) return;
    void configStore.getProvider().then((cfg) => {
      const model = modelForTask(cfg, 'resumeTailoring');
      setEstimate(estimateCost(model, jd.text + JSON.stringify(masterForPrompt(base)), 900));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jd?.text, masterId, masterDoc]);

  // Everything the overlay persists; autosave keys off this signature.
  const signature = JSON.stringify({ name: displayResumeName, masterId, diffs, keywords, editedDocument });

  const runSave = async (): Promise<boolean> => {
    if (app?.id == null) return false;
    setSaveState('saving');
    try {
      const existingId = app.resumeOverlayId ?? overlayIdRef.current;
      const overlayId = await resumeRepo.upsertOverlay({
        id: existingId ?? undefined,
        applicationId: app.id,
        name: displayResumeName,
        masterId,
        diffs,
        emphasizedKeywords: keywords,
        editedDocument,
        createdAt: nowIso(),
        updatedAt: nowIso(),
      });
      await applicationRepo.update(app.id, { resumeOverlayId: overlayId });
      lastSaved.current = signature;
      if (existingId == null) skipHydrate.current = true;
      overlayIdRef.current = overlayId;
      data.reload();
      // A change made while this save was in flight stays marked unsaved.
      setSaveState(saveTimer.current == null ? 'saved' : 'dirty');
      return true;
    } catch (e) {
      setSaveState('dirty');
      toast.error(e instanceof Error ? e.message : 'Saving the résumé failed');
      return false;
    }
  };

  // Autosave: debounce any change to the persisted overlay — no more silent data loss.
  useEffect(() => {
    if (lastSaved.current === null || lastSaved.current === signature) {
      lastSaved.current = signature;
      return;
    }
    if (app?.id == null) return;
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
  }, [signature, app?.id]);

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

  // Switching base invalidates AI diffs and manual edits (they reference the old base).
  const changeBase = (v: string) => {
    setMasterId(Number(v) || 0);
    setDiffs([]);
    setKeywords([]);
    setEditedDocument(null);
    setEditing(false);
  };

  const runTailor = async () => {
    if (!jd?.text) return;
    setBusy(true);
    setError(null);
    try {
      const res = await callWorker({
        type: 'tailorResume',
        scope: { jobDescription: jd.text, resume: masterForPrompt(base), profile: { summary: resume.summary } },
      });
      setEditedDocument(null);
      setEditing(false);
      setDiffs(res.diffs);
      setKeywords(res.emphasizedKeywords);
      if (res.diffs.length === 0) toast.info('No changes suggested — your résumé already fits well.');
      else toast.success(`${res.diffs.length} suggestions. Accept the ones you like.`);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Tailoring failed';
      setError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  };

  const tailor = () => {
    if (editedDocument) setConfirmRetailor(true);
    else void runTailor();
  };

  const setStatus = (id: string, status: ResumeDiff['status']) => setDiffs((ds) => ds.map((d) => (d.id === id ? { ...d, status } : d)));
  const reviewAll = (status: ResumeDiff['status']) => setDiffs((ds) => ds.map((d) => (d.status === 'proposed' ? { ...d, status } : d)));

  const startEditing = () => {
    setEditedDocument(pickDocument(effective));
    setEditing(true);
  };
  const discardEdits = () => {
    setEditedDocument(null);
    setEditing(false);
    toast.info('Manual edits discarded — back to the tailored version.');
  };

  // Snapshot the tailored/edited résumé into the standalone Résumés collection as
  // a new master, so a good tailored version can be reused across applications.
  const saveToMasters = async () => {
    try {
      await resumeRepo.createMaster(displayResumeName, effective);
      toast.success(`Saved “${displayResumeName}” to your résumés.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Saving to your résumés failed');
    }
  };

  const exporter = useResumeExport(effective, displayResumeName);

  const acceptedCount = diffs.filter((d) => d.status === 'accepted').length;
  const proposed = diffs.filter((d) => d.status === 'proposed');

  return (
    <div data-testid="application-resume-tab">
      <div class="grid-2" style={{ marginBottom: 16 }} data-testid="application-resume-setup">
        <Field label="Résumé name">
          <input
            class="input"
            value={resumeName}
            onInput={(e) => setResumeName(e.currentTarget.value)}
            data-testid="application-resume-name"
          />
        </Field>
        <Field label="Base résumé">
          <select
            class="select"
            value={String(masterId)}
            onChange={(e) => changeBase(e.currentTarget.value)}
            data-testid="application-resume-base-select"
          >
            <option value="0">Default résumé</option>
            {masters?.map((m) => (
              <option key={m.id} value={String(m.id)}>
                {m.name || 'Untitled résumé'}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <div class="row wrap" style={{ gap: 8, marginBottom: 16 }} data-testid="application-resume-ai-actions">
        {jd?.text ? (
          <>
            <Button variant="primary" loading={busy} onClick={tailor} data-testid="application-resume-tailor">
              <IconWand size={15} /> {diffs.length ? 'Re-tailor' : 'Tailor to this job'}
            </Button>
            {estimate != null && (
              <span class="hint" data-testid="application-resume-estimate">
                ~{formatCost(estimate)}
              </span>
            )}
          </>
        ) : (
          <span class="hint" data-testid="application-resume-no-jd-hint">
            <IconDoc size={13} /> Add a JD to this application to tailor with AI — or edit and export the base résumé below.
          </span>
        )}
      </div>

      {error && !busy && (
        <div style={{ marginBottom: 16 }} data-testid="application-resume-error">
          <Callout
            tone="danger"
            title="Tailoring failed"
            action={
              <Button size="sm" onClick={() => void runTailor()} data-testid="application-resume-retry">
                Retry
              </Button>
            }
          >
            {error}
          </Callout>
        </div>
      )}

      {keywords.length > 0 && !editedDocument && (
        <div class="row wrap" style={{ gap: 6, marginBottom: 16 }} data-testid="application-resume-keywords">
          <span class="hint" data-testid="application-resume-keywords-label">
            Emphasize:
          </span>
          {keywords.map((k, i) => (
            <span key={k} class="chip" data-testid={`application-resume-keyword-${i}`}>
              {k}
            </span>
          ))}
        </div>
      )}

      {busy && diffs.length === 0 && (
        <div class="col" style={{ gap: 8, marginBottom: 20 }} data-testid="application-resume-tailoring-skeleton">
          <span class="hint">Analyzing the JD against your résumé…</span>
          <Skeleton block lines={2} />
        </div>
      )}

      {!editedDocument && proposed.length > 0 && (
        <div style={{ marginBottom: 20 }} data-testid="application-resume-proposed-changes">
          <div class="spread" style={{ marginBottom: 10, gap: 8, flexWrap: 'wrap' }} data-testid="application-resume-proposed-header">
            <h4 data-testid="application-resume-proposed-changes-title">
              Proposed changes <Badge data-testid="application-resume-proposed-count">{proposed.length} to review</Badge>
            </h4>
            <div class="row" style={{ gap: 8 }} data-testid="application-resume-review-actions">
              <span class="hint" data-testid="application-resume-review-progress">
                {diffs.length - proposed.length} of {diffs.length} reviewed
              </span>
              <Button size="sm" variant="ghost" onClick={() => reviewAll('rejected')} data-testid="application-resume-reject-all">
                Reject all
              </Button>
              <Button size="sm" variant="primary" onClick={() => reviewAll('accepted')} data-testid="application-resume-accept-all">
                <IconCheck size={13} /> Accept all
              </Button>
            </div>
          </div>
          <div class="col" style={{ gap: 10 }} data-testid="application-resume-diff-list">
            {proposed.map((d) => (
              <DiffCard key={d.id} diff={d} onAccept={() => setStatus(d.id, 'accepted')} onReject={() => setStatus(d.id, 'rejected')} />
            ))}
          </div>
        </div>
      )}

      <div data-testid="application-resume-document">
        {/* One wrap-safe toolbar owns every document action — rows wrap as
            units, so overlap is structurally impossible at any panel width. */}
        <div class="toolbar toolbar-sticky" data-testid="application-resume-document-actions">
          <h4 class="row" style={{ gap: 8 }} data-testid="application-resume-document-title">
            {editing ? 'Edit résumé' : 'Preview'}
            {editedDocument ? (
              <Badge tone="info" data-testid="application-resume-manual-edit-badge">
                Manually edited
              </Badge>
            ) : (
              acceptedCount > 0 && (
                <Badge tone="success" data-testid="application-resume-accepted-count">
                  {acceptedCount} applied
                </Badge>
              )
            )}
          </h4>
          <span class="toolbar-spacer" />
          <SaveStatus state={saveState} />
          {editedDocument && !editing && (
            <Button size="sm" variant="ghost" onClick={discardEdits} data-testid="application-resume-discard-edits">
              <IconX size={13} /> Discard edits
            </Button>
          )}
          {editing ? (
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)} data-testid="application-resume-done-editing">
              <IconEye size={14} /> Done
            </Button>
          ) : (
            <Button size="sm" variant="ghost" onClick={startEditing} data-testid="application-resume-edit">
              <IconPencil size={14} /> Edit
            </Button>
          )}
          <Menu
            label="Export"
            icon={<IconDownload size={14} />}
            items={[
              {
                label: 'Copy as text',
                icon: <IconCopy size={14} />,
                onSelect: () => void exporter.copyText(),
                'data-testid': 'resume-export-copy',
              },
              {
                label: 'Download .md',
                icon: <IconDownload size={14} />,
                onSelect: exporter.downloadMd,
                'data-testid': 'resume-export-markdown',
              },
              {
                label: 'Download PDF',
                icon: <IconDoc size={14} />,
                onSelect: () => void exporter.exportPdf(),
                'data-testid': 'resume-export-pdf',
              },
              'divider',
              {
                label: 'Save to Résumés',
                icon: <IconPlus size={14} />,
                onSelect: () => void saveToMasters(),
                'data-testid': 'application-resume-save-to-masters',
              },
            ]}
            data-testid="application-resume-export"
          />
        </div>
        {editing && editedDocument ? (
          <ResumeEditor value={editedDocument} onChange={setEditedDocument} />
        ) : (
          <ResumePreview doc={effective} />
        )}
      </div>

      {confirmRetailor && (
        <ConfirmDialog
          title="Discard manual edits?"
          message="Re-tailoring regenerates from your base résumé and discards your manual edits. Continue?"
          confirmLabel="Re-tailor"
          danger
          onConfirm={() => {
            setConfirmRetailor(false);
            void runTailor();
          }}
          onCancel={() => setConfirmRetailor(false)}
        />
      )}
    </div>
  );
}

function defaultResumeName(company?: string, role?: string): string {
  const subject = [company, role]
    .map((s) => s?.trim())
    .filter(Boolean)
    .join(' · ');
  return subject ? `${subject} résumé` : 'Application résumé';
}

function normalizeResumeName(name: unknown, fallback: string): string {
  const trimmed = typeof name === 'string' ? name.trim() : '';
  return trimmed || fallback;
}

function DiffCard({ diff, onAccept, onReject }: { diff: ResumeDiff; onAccept: () => void; onReject: () => void }) {
  const tone = diff.op === 'add' ? 'var(--success)' : diff.op === 'remove' ? 'var(--danger)' : 'var(--info)';
  return (
    <div class="card" data-testid={`application-resume-diff-${diff.id}`}>
      <div class="spread" style={{ marginBottom: 8 }} data-testid={`application-resume-diff-${diff.id}-header`}>
        <Badge tone={tone} data-testid={`application-resume-diff-${diff.id}-badge`}>
          {diff.op} · {diff.target}
        </Badge>
        <div class="row" style={{ gap: 6 }} data-testid={`application-resume-diff-${diff.id}-actions`}>
          <Button
            size="sm"
            variant="ghost"
            class="btn-icon"
            onClick={onReject}
            title="Reject"
            data-testid={`application-resume-diff-${diff.id}-reject`}
          >
            <IconX size={15} />
          </Button>
          <Button
            size="sm"
            variant="primary"
            class="btn-icon"
            onClick={onAccept}
            title="Accept"
            data-testid={`application-resume-diff-${diff.id}-accept`}
          >
            <IconCheck size={15} />
          </Button>
        </div>
      </div>
      {diff.before && (
        <div
          style={{
            background: 'var(--del)',
            border: '1px solid var(--del-border)',
            borderRadius: 8,
            padding: '6px 10px',
            marginBottom: 6,
            fontSize: 'var(--fs-sm)',
            textDecoration: 'line-through',
            opacity: 0.8,
          }}
          data-testid={`application-resume-diff-${diff.id}-before`}
        >
          {diff.before}
        </div>
      )}
      {diff.after && (
        <div
          style={{
            background: 'var(--add)',
            border: '1px solid var(--add-border)',
            borderRadius: 8,
            padding: '6px 10px',
            fontSize: 'var(--fs-sm)',
          }}
          data-testid={`application-resume-diff-${diff.id}-after`}
        >
          {diff.after}
        </div>
      )}
      {diff.rationale && (
        <p class="hint" style={{ margin: '8px 0 0' }} data-testid={`application-resume-diff-${diff.id}-rationale`}>
          {diff.rationale}
        </p>
      )}
    </div>
  );
}

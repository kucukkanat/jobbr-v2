import { useEffect, useRef, useState } from 'preact/hooks';
import { Button, Field, Badge, Meter, Callout, ConfirmDialog } from '@/ui/components/primitives';
import { useToast } from '@/ui/components/toast';
import { IconChat, IconMic, IconRefresh, IconStop } from '@/ui/components/Icon';
import { streamWorker, callWorker, type StreamHandle } from '@/lib/messaging/client';
import { estimateCost, formatCost } from '@/lib/ai/cost';
import { modelForTask } from '@/lib/ai/service';
import { configStore } from '@/lib/storage/store';
import { mockRepo } from '@/lib/storage/repos';
import { defaultMockConfig, nowIso } from '@/lib/domain/factories';
import { cleanTurns, sessionForApplication, sessionScorecard } from './mockSession';
import type { AppData } from './useAppData';
import type { AnswerFeedback, ID, MockConfig, MockSession, MockTurn } from '@/lib/domain/types';

type Phase = 'setup' | 'resume' | 'live' | 'ended';

const STATUS: Record<Exclude<Phase, 'setup'>, { tone: 'info' | 'success' | 'warning'; label: string }> = {
  resume: { tone: 'info', label: 'Saved session' },
  live: { tone: 'success', label: 'Live mock' },
  ended: { tone: 'warning', label: 'Session ended' },
};

export function MockTab({ data }: { data: AppData }) {
  const toast = useToast();
  const { app, jd } = data;
  const [config, setConfig] = useState<MockConfig>(defaultMockConfig({ role: app?.role ?? '', company: app?.company ?? '' }));
  const [phase, setPhase] = useState<Phase>('setup');
  const [turns, setTurns] = useState<MockTurn[]>([]);
  const [scorecard, setScorecard] = useState<AnswerFeedback | null>(null);
  const [answer, setAnswer] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [scoring, setScoring] = useState(false);
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [estimate, setEstimate] = useState<number | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<StreamHandle | null>(null);
  const sessionIdRef = useRef<ID | null>(null);
  // Serialized write queue: concurrent persists must never both see "no row yet"
  // and create duplicates — the invariant is one MockSession row per application.
  const writeQueue = useRef(Promise.resolve());

  const queuePersist = (row: Omit<MockSession, 'id' | 'createdAt'>) => {
    writeQueue.current = writeQueue.current.then(async () => {
      if (sessionIdRef.current != null) {
        await mockRepo.update(sessionIdRef.current, row);
      } else {
        const id = await mockRepo.create({ ...row, createdAt: nowIso() });
        if (typeof id === 'number') sessionIdRef.current = id;
      }
    });
  };

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [turns, streaming]);

  // Restore any stored session so transcripts survive panel restarts (P0).
  useEffect(() => {
    if (app?.id == null) return;
    let stale = false;
    void sessionForApplication(app.id).then((s) => {
      if (stale || s?.id == null) return;
      // Adopt the row even when empty so every future persist stays an update.
      sessionIdRef.current = s.id;
      if (!s.turns.length) return;
      setConfig(s.config);
      setTurns(s.turns);
      setScorecard(s.scorecard);
      setPhase(s.scorecard ? 'ended' : 'resume');
    });
    return () => {
      stale = true;
    };
  }, [app?.id]);

  // Persist whenever the transcript settles (stream done, feedback attached,
  // session ended) — muted mid-stream so we don't write once per token.
  useEffect(() => {
    if (streaming || app?.id == null) return;
    const clean = cleanTurns(turns);
    if (!clean.length) return;
    queuePersist({ applicationId: app.id, config, turns: clean, scorecard });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turns, scorecard, streaming]);

  // Per-question cost hint, gated on the user's preference.
  useEffect(() => {
    void Promise.all([configStore.getProvider(), configStore.getUi()]).then(([provider, ui]) => {
      if (!ui.costWarnings) return;
      setEstimate(estimateCost(modelForTask(provider, 'mockInterview'), jd?.text ?? '', 200));
    });
  }, [jd?.text]);

  const askNext = (history: MockTurn[]) => {
    setStreaming(true);
    setTurns([...history, { role: 'interviewer', text: '' }]);
    const transcript = history.map((t) => ({ role: t.role, text: t.text }));
    const handle = streamWorker({ type: 'mockTurn', scope: { config, jobDescription: jd?.text ?? '' }, transcript }, (chunk) =>
      setTurns((ts) => {
        const copy = [...ts];
        const last = copy[copy.length - 1];
        if (last) copy[copy.length - 1] = { ...last, text: last.text + chunk };
        return copy;
      }),
    );
    handleRef.current = handle;
    handle.done.catch((e: unknown) => toast.error(e instanceof Error ? e.message : 'Interviewer error')).finally(() => setStreaming(false));
  };

  const start = () => {
    setPhase('live');
    setScorecard(null);
    setTurns([]);
    askNext([]);
  };

  const resume = () => {
    setPhase('live');
    const clean = cleanTurns(turns);
    // The interviewer speaks next unless a question is already awaiting an answer.
    if (clean[clean.length - 1]?.role !== 'interviewer') askNext(clean);
  };

  const endSession = () => {
    // cancel() leaves `done` pending forever by design, so unwind state here.
    handleRef.current?.cancel();
    setStreaming(false);
    setTurns(cleanTurns);
    setScorecard(sessionScorecard(turns));
    setPhase('ended');
  };

  const restart = () => {
    handleRef.current?.cancel();
    setStreaming(false);
    setScoring(false);
    const id = sessionIdRef.current;
    sessionIdRef.current = null;
    // Queued behind in-flight persists so a late write can't resurrect the row.
    writeQueue.current = writeQueue.current.then(async () => {
      if (id != null) await mockRepo.remove(id);
    });
    setTurns([]);
    setScorecard(null);
    setAnswer('');
    setConfirmRestart(false);
    setPhase('setup');
  };

  const submitAnswer = async () => {
    if (!answer.trim() || streaming) return;
    const question = [...turns].reverse().find((t) => t.role === 'interviewer')?.text ?? '';
    const myTurn: MockTurn = { role: 'candidate', text: answer };
    const history = [...turns, myTurn];
    setTurns(history);
    setAnswer('');
    // Persist the answer immediately — the settle-effect stays muted while the next question streams.
    if (app?.id != null) queuePersist({ applicationId: app.id, config, turns: cleanTurns(history), scorecard });

    // Score in the background while the next question streams.
    setScoring(true);
    void callWorker({ type: 'scoreAnswer', scope: { question, answer: myTurn.text } })
      .then((fb) => {
        const feedback: AnswerFeedback = {
          starAdherence: fb.starAdherence,
          specificity: fb.specificity,
          relevance: fb.relevance,
          notes: fb.notes,
        };
        setTurns((ts) => ts.map((t) => (t === myTurn ? { ...t, feedback } : t)));
      })
      .catch(() => {})
      .finally(() => setScoring(false));

    askNext(history);
  };

  if (phase === 'setup') {
    return (
      <div style={{ maxWidth: 480 }} data-testid="application-mock-setup">
        <p class="muted" style={{ marginTop: 0 }} data-testid="application-mock-setup-copy">
          Configure your interviewer, then practice one question at a time with instant feedback.
        </p>
        <div class="grid-2" data-testid="application-mock-config-fields">
          <Field label="Role">
            <input
              class="input"
              value={config.role}
              onInput={(e) => setConfig({ ...config, role: e.currentTarget.value })}
              data-testid="application-mock-role"
            />
          </Field>
          <Field label="Seniority">
            <input
              class="input"
              value={config.seniority}
              onInput={(e) => setConfig({ ...config, seniority: e.currentTarget.value })}
              data-testid="application-mock-seniority"
            />
          </Field>
          <Field label="Company">
            <input
              class="input"
              value={config.company}
              onInput={(e) => setConfig({ ...config, company: e.currentTarget.value })}
              data-testid="application-mock-company"
            />
          </Field>
          <Field label="Style">
            <select
              class="select"
              value={config.style}
              onChange={(e) => setConfig({ ...config, style: e.currentTarget.value as MockConfig['style'] })}
              data-testid="application-mock-style"
            >
              <option value="friendly">Friendly</option>
              <option value="neutral">Neutral</option>
              <option value="tough">Tough</option>
            </select>
          </Field>
          <Field label="Focus">
            <select
              class="select"
              value={config.focus}
              onChange={(e) => setConfig({ ...config, focus: e.currentTarget.value as MockConfig['focus'] })}
              data-testid="application-mock-focus"
            >
              <option value="mixed">Mixed</option>
              <option value="behavioral">Behavioral</option>
              <option value="technical">Technical</option>
            </select>
          </Field>
        </div>
        <Button variant="primary" class="btn-block" style={{ marginTop: 8 }} onClick={start} data-testid="application-mock-start">
          <IconChat size={16} /> Start mock interview
        </Button>
        {estimate != null && (
          <div class="hint center" style={{ marginTop: 6 }} data-testid="application-mock-estimate">
            ~{formatCost(estimate)} per question
          </div>
        )}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 190px)' }} data-testid="application-mock-session">
      <div class="spread" style={{ marginBottom: 12 }} data-testid="application-mock-session-header">
        <Badge tone={STATUS[phase].tone} data-testid="application-mock-status">
          <span class="badge-dot" /> {STATUS[phase].label} · {config.style}
        </Badge>
        <div class="row" style={{ gap: 6 }} data-testid="application-mock-session-actions">
          {phase === 'resume' && (
            <Button size="sm" variant="primary" onClick={resume} data-testid="application-mock-resume">
              <IconChat size={14} /> Resume session
            </Button>
          )}
          {phase === 'live' && (
            <Button size="sm" variant="ghost" onClick={endSession} data-testid="application-mock-end">
              <IconStop size={14} /> End session
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setConfirmRestart(true)} data-testid="application-mock-restart">
            <IconRefresh size={14} /> Restart
          </Button>
        </div>
      </div>

      {phase === 'resume' && (
        <div style={{ marginBottom: 12 }}>
          <Callout tone="info" title="Saved session restored">
            Pick up where you left off — resume to keep answering, or restart to clear this transcript.
          </Callout>
        </div>
      )}

      {phase === 'ended' && <ScorecardCard scorecard={scorecard} turns={turns} />}

      <div
        ref={scrollRef}
        class="col"
        style={{ gap: 12, overflowY: 'auto', flex: 1, paddingRight: 4 }}
        data-testid="application-mock-transcript"
      >
        {turns.map((t, i) => (
          <Bubble key={i} turn={t} index={i} />
        ))}
        {scoring && (
          <div class="hint pulse" data-testid="application-mock-scoring">
            Scoring your answer…
          </div>
        )}
      </div>

      {phase === 'live' && (
        <>
          <div class="row" style={{ gap: 8, marginTop: 12, alignItems: 'flex-end' }} data-testid="application-mock-answer-row">
            <textarea
              class="textarea"
              style={{ minHeight: 56 }}
              placeholder="Type your answer…"
              value={answer}
              onInput={(e) => setAnswer(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.shiftKey) return; // Shift+Enter = newline
                e.preventDefault();
                void submitAnswer(); // plain Enter and the legacy ⌘/Ctrl+Enter both send
              }}
              data-testid="application-mock-answer"
            />
            <Button variant="primary" disabled={!answer.trim() || streaming} onClick={submitAnswer} data-testid="application-mock-send">
              Send
            </Button>
          </div>
          <div class="hint center" style={{ marginTop: 4 }} data-testid="application-mock-shortcut-hint">
            Enter to send · Shift+Enter for a new line
          </div>
        </>
      )}

      {confirmRestart && (
        <ConfirmDialog
          title="Restart mock interview?"
          message="This clears the saved transcript and scorecard for this application."
          confirmLabel="Restart"
          danger
          onConfirm={restart}
          onCancel={() => setConfirmRestart(false)}
        />
      )}
    </div>
  );
}

function ScorecardCard({ scorecard, turns }: { scorecard: AnswerFeedback | null; turns: MockTurn[] }) {
  const answered = turns.filter((t) => t.role === 'candidate' && t.feedback).length;
  return (
    <div class="card" style={{ marginBottom: 12 }} data-testid="application-mock-scorecard">
      <div class="spread" style={{ marginBottom: 10 }} data-testid="application-mock-scorecard-header">
        <strong style={{ fontSize: 'var(--fs-sm)' }}>Session scorecard</strong>
        <Badge tone={answered > 0 ? 'accent' : undefined} data-testid="application-mock-scorecard-count">
          {answered} scored answer{answered === 1 ? '' : 's'}
        </Badge>
      </div>
      {scorecard ? (
        <>
          <div class="row" style={{ gap: 14, marginBottom: 8 }}>
            <Score label="STAR" value={scorecard.starAdherence} testId="application-mock-scorecard-star" />
            <Score label="Specific" value={scorecard.specificity} testId="application-mock-scorecard-specific" />
            <Score label="Relevant" value={scorecard.relevance} testId="application-mock-scorecard-relevant" />
          </div>
          <p class="muted" style={{ margin: 0 }} data-testid="application-mock-scorecard-verdict">
            {scorecard.notes}
          </p>
        </>
      ) : (
        <p class="muted" style={{ margin: 0 }} data-testid="application-mock-scorecard-empty">
          No answers were scored this session.
        </p>
      )}
    </div>
  );
}

function Bubble({ turn, index }: { turn: MockTurn; index: number }) {
  const isInterviewer = turn.role === 'interviewer';
  return (
    <div style={{ alignSelf: isInterviewer ? 'flex-start' : 'flex-end', maxWidth: '85%' }} data-testid={`application-mock-turn-${index}`}>
      <div
        class="card"
        style={{
          background: isInterviewer ? 'var(--surface)' : 'var(--accent-soft)',
          borderColor: isInterviewer ? 'var(--border)' : 'transparent',
          padding: '10px 14px',
        }}
        data-testid={`application-mock-turn-${index}-bubble`}
      >
        <div
          class="hint"
          style={{ marginBottom: 4, display: 'flex', gap: 6, alignItems: 'center' }}
          data-testid={`application-mock-turn-${index}-speaker`}
        >
          {isInterviewer ? <IconMic size={12} /> : null}
          {isInterviewer ? 'Interviewer' : 'You'}
        </div>
        <div style={{ fontSize: 'var(--fs-md)', whiteSpace: 'pre-wrap' }} data-testid={`application-mock-turn-${index}-text`}>
          {turn.text || <span class="pulse">…</span>}
        </div>
      </div>
      {turn.feedback && <FeedbackCard fb={turn.feedback} index={index} />}
    </div>
  );
}

function FeedbackCard({ fb, index }: { fb: AnswerFeedback; index: number }) {
  return (
    <div
      class="card"
      style={{ marginTop: 6, padding: 12, fontSize: 'var(--fs-sm)' }}
      data-testid={`application-mock-turn-${index}-feedback`}
    >
      <div class="row" style={{ gap: 14, marginBottom: 8 }}>
        <Score label="STAR" value={fb.starAdherence} testId={`application-mock-turn-${index}-feedback-star`} />
        <Score label="Specific" value={fb.specificity} testId={`application-mock-turn-${index}-feedback-specific`} />
        <Score label="Relevant" value={fb.relevance} testId={`application-mock-turn-${index}-feedback-relevant`} />
      </div>
      <p class="muted" style={{ margin: 0 }} data-testid={`application-mock-turn-${index}-feedback-notes`}>
        {fb.notes}
      </p>
    </div>
  );
}

function Score({ label, value, testId }: { label: string; value: number; testId: string }) {
  return (
    <div style={{ flex: 1 }} data-testid={testId}>
      <div class="spread" style={{ marginBottom: 3 }} data-testid={`${testId}-header`}>
        <span class="hint" data-testid={`${testId}-label`}>
          {label}
        </span>
        <span class="mono" style={{ fontSize: 'var(--fs-xs)' }} data-testid={`${testId}-value`}>
          {value}
        </span>
      </div>
      <Meter value={value} testId={`${testId}-meter`} />
    </div>
  );
}

import { useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { Badge, Button, Callout, Field, ScoreRing } from '@/ui/components/primitives';
import { useToast } from '@/ui/components/toast';
import {
  IconArrow,
  IconBolt,
  IconBook,
  IconChat,
  IconCheck,
  IconChevronDown,
  IconClock,
  IconDoc,
  IconExternal,
  IconPencil,
  IconUser,
} from '@/ui/components/Icon';
import { applicationRepo, jdRepo } from '@/lib/storage/repos';
import { STAGES, type Stage } from '@/lib/domain/types';
import { nowIso } from '@/lib/domain/factories';
import { formatRelative } from '@/ui/lib/time';
import { scoreColor, verdict } from '@/ui/lib/score';
import { suggestNextStep, type NextStep } from './nextStep';
import type { AppData, AppArtifacts } from './useAppData';

type ToolTab = 'fit' | 'resume' | 'cover' | 'brief' | 'mock';

/** Overview = status dashboard + dispatcher. The other tabs are workbenches;
 *  this one says where the application stands and which workbench to open. */
export function OverviewTab({
  data,
  artifacts,
  onNavigateTab,
}: {
  data: AppData;
  artifacts: AppArtifacts | undefined;
  onNavigateTab: (tab: ToolTab) => void;
}) {
  const toast = useToast();
  const app = data.app;
  const [jdText, setJdText] = useState(data.jd?.text ?? '');
  const [editingJd, setEditingJd] = useState(false);
  const [editingReminder, setEditingReminder] = useState(false);
  // Frozen at mount: a fresh capture missing its basics invites completion; a
  // mature one stays folded — and typing into Company must not collapse it.
  const [detailsOpen] = useState(() => !app?.company.trim() || !app?.role.trim());
  const jdRef = useRef<HTMLDivElement>(null);
  if (!app?.id) return null;
  const id = app.id;

  const patch = (p: Parameters<typeof applicationRepo.update>[1]) => void data.updateApp(p);
  const report = artifacts?.report;
  const due = app.nextActionAt ? new Date(app.nextActionAt) : null;
  const overdue = due != null && due.getTime() < Date.now();

  const saveJd = async () => {
    // JD snapshots are immutable history (PRD §6) — always create a fresh one
    // and re-point the application, rather than mutating the old snapshot.
    const newId = await jdRepo.create({
      applicationId: id,
      company: app.company,
      title: app.role,
      location: app.location,
      text: jdText,
      sourceUrl: app.sourceUrl,
      capturedAt: nowIso(),
    });
    await applicationRepo.update(id, { jdSnapshotId: newId });
    setEditingJd(false);
    data.reload();
    toast.success('Job description saved.');
  };

  const runSuggestion = (step: NextStep) => {
    if (step.tab) {
      onNavigateTab(step.tab);
      return;
    }
    if (step.key === 'add-jd') {
      setEditingJd(true);
      jdRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else setEditingReminder(true);
  };

  const clearReminder = () => {
    patch({ nextActionAt: null, nextActionNote: '' });
    setEditingReminder(false);
    toast.info('Reminder cleared.');
  };

  const suggestion = suggestNextStep({ stage: app.stage, hasJd: Boolean(data.jd?.text), hasReport: report != null });
  const detailsPreview = [app.location, app.salary]
    .map((s) => s.trim())
    .filter(Boolean)
    .join(' · ');

  return (
    <div class="col" style={{ gap: 'var(--s-4)', maxWidth: 680 }} data-testid="application-overview">
      {/* 1. Where this stands */}
      <div class="card" data-testid="application-overview-status">
        <div class="spread" style={{ alignItems: 'flex-start', gap: 'var(--s-4)' }}>
          <div class="col grow" style={{ gap: 'var(--s-2)', minWidth: 0 }}>
            <span class="hint" data-testid="application-overview-recency">
              Added {formatRelative(app.createdAt)} · updated {formatRelative(app.updatedAt)}
            </span>
            {app.stage !== 'closed' && <StageTrack stage={app.stage} />}
            <Meta app={app} />
          </div>
          {report && (
            <button
              class="btn-unstyled col"
              style={{ alignItems: 'center', gap: 4, flex: 'none' }}
              onClick={() => onNavigateTab('fit')}
              aria-label={`Fit score ${report.overallScore} of 100 — open the Fit tab`}
              data-testid="application-overview-fit"
            >
              <ScoreRing score={report.overallScore} color={scoreColor(report.overallScore)} size={44} testId="application-overview-fit" />
              <span class="hint">{verdict(report.overallScore)}</span>
            </button>
          )}
        </div>
      </div>

      {/* 2. What to do next: an explicit reminder wins; otherwise the ladder suggests */}
      {due != null || editingReminder ? (
        <div
          class="card"
          style={overdue ? { borderColor: 'color-mix(in srgb, var(--danger) 40%, transparent)' } : undefined}
          data-testid="application-overview-next"
        >
          <div class="spread" style={{ marginBottom: 'var(--s-3)' }}>
            <span class="label row" style={{ gap: 6 }}>
              <IconClock size={14} /> Next step
            </span>
            <Button size="sm" variant="ghost" onClick={() => setEditingReminder((e) => !e)} data-testid="application-overview-next-edit">
              {editingReminder ? (
                <>
                  <IconCheck size={13} /> Done editing
                </>
              ) : (
                <>
                  <IconPencil size={13} /> Edit
                </>
              )}
            </Button>
          </div>
          {editingReminder ? (
            <div class="grid-2" data-testid="application-overview-reminder-fields">
              <Field label="When" hint="We'll remind you with a notification.">
                <input
                  class="input"
                  type="datetime-local"
                  value={toLocalInput(app.nextActionAt)}
                  onInput={(e) => patch({ nextActionAt: e.currentTarget.value ? new Date(e.currentTarget.value).toISOString() : null })}
                  data-testid="application-overview-next-action-at"
                />
              </Field>
              <Field label="Note">
                <input
                  class="input"
                  value={app.nextActionNote}
                  placeholder="Follow up with recruiter"
                  onInput={(e) => patch({ nextActionNote: e.currentTarget.value })}
                  data-testid="application-overview-next-action-note"
                />
              </Field>
            </div>
          ) : (
            <div class="row wrap" data-testid="application-overview-next-summary">
              {due && (
                <Badge tone={overdue ? 'danger' : 'info'} class="tabular">
                  {overdue ? 'Overdue' : 'Due'} {due.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                </Badge>
              )}
              <span class="grow truncate" style={{ fontSize: 'var(--fs-sm)' }} title={app.nextActionNote || undefined}>
                {app.nextActionNote}
              </span>
              <Button size="sm" variant="ghost" onClick={clearReminder} data-testid="application-overview-next-done">
                <IconCheck size={13} /> Done
              </Button>
            </div>
          )}
        </div>
      ) : (
        suggestion && (
          <div data-testid="application-overview-next-suggestion">
            <Callout
              tone="accent"
              icon={<IconBolt size={15} />}
              title={suggestion.label}
              action={
                <div class="row wrap" style={{ gap: 'var(--s-2)' }}>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => runSuggestion(suggestion)}
                    data-testid="application-overview-suggested-action"
                  >
                    {suggestion.cta}
                  </Button>
                  {suggestion.key !== 'set-reminder' && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setEditingReminder(true)}
                      data-testid="application-overview-set-reminder"
                    >
                      Set reminder
                    </Button>
                  )}
                </div>
              }
            >
              {suggestion.hint}
            </Callout>
          </div>
        )
      )}

      {/* 3. Paths into the AI workbenches, with done-state */}
      <div class="tool-grid" data-testid="application-overview-tools">
        <ToolChip
          icon={<IconDoc size={15} />}
          label="Résumé"
          done={artifacts?.resume}
          onClick={() => onNavigateTab('resume')}
          testId="application-overview-tool-resume"
        />
        <ToolChip
          icon={<IconUser size={15} />}
          label="Cover letter"
          done={artifacts?.cover}
          onClick={() => onNavigateTab('cover')}
          testId="application-overview-tool-cover"
        />
        <ToolChip
          icon={<IconBook size={15} />}
          label="Brief"
          done={artifacts?.brief}
          onClick={() => onNavigateTab('brief')}
          testId="application-overview-tool-brief"
        />
        <ToolChip
          icon={<IconChat size={15} />}
          label="Mock"
          done={artifacts?.mock}
          onClick={() => onNavigateTab('mock')}
          testId="application-overview-tool-mock"
        />
      </div>

      {/* 4. Working notes — the highest-touch edit stays visible */}
      <Field label="Notes">
        <textarea
          class="textarea"
          rows={3}
          value={app.notes}
          onInput={(e) => patch({ notes: e.currentTarget.value })}
          data-testid="application-overview-notes"
        />
      </Field>

      {/* 5. The fuel for every AI tab */}
      <div ref={jdRef} data-testid="application-overview-jd">
        <div class="spread" style={{ marginBottom: 8 }} data-testid="application-overview-jd-header">
          <span class="label" data-testid="application-overview-jd-label">
            Job description
          </span>
          {editingJd ? (
            <div class="row" style={{ gap: 6 }}>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setJdText(data.jd?.text ?? '');
                  setEditingJd(false);
                }}
                data-testid="application-overview-jd-cancel"
              >
                Cancel
              </Button>
              <Button size="sm" variant="primary" onClick={saveJd} data-testid="application-overview-jd-save">
                Save JD
              </Button>
            </div>
          ) : (
            <Button size="sm" variant="ghost" onClick={() => setEditingJd(true)} data-testid="application-overview-jd-edit">
              {data.jd?.text ? 'Edit' : 'Add JD'}
            </Button>
          )}
        </div>
        {editingJd ? (
          <textarea
            class="textarea"
            rows={10}
            value={jdText}
            placeholder="Paste the job description…"
            onInput={(e) => setJdText(e.currentTarget.value)}
            data-testid="application-overview-jd-textarea"
          />
        ) : (
          <div
            class="card"
            style={{
              maxHeight: 240,
              overflow: 'auto',
              whiteSpace: 'pre-wrap',
              overflowWrap: 'anywhere',
              lineHeight: 1.6,
              tabSize: 2,
              fontSize: 'var(--fs-sm)',
              color: data.jd?.text ? 'var(--text)' : 'var(--text-faint)',
            }}
            data-testid="application-overview-jd-preview"
          >
            {data.jd?.text || 'No job description yet. Add it to unlock fit scoring, tailoring, briefs, and mocks.'}
          </div>
        )}
      </div>

      {/* 6. The record — displayed by the header/status card, edited here */}
      {/* `open` never changes after mount, so preact won't rewrite the
          attribute on re-render — the user's own toggle sticks. */}
      <details class="disclosure" open={detailsOpen} data-testid="application-overview-details">
        <summary data-testid="application-overview-details-summary">
          Details
          <span class="disclosure-preview">{detailsPreview}</span>
          <IconChevronDown size={14} />
        </summary>
        <div class="disclosure-body">
          <div class="grid-2" data-testid="application-overview-basic-fields">
            <Field label="Company">
              <input
                class="input"
                value={app.company}
                onInput={(e) => patch({ company: e.currentTarget.value })}
                data-testid="application-overview-company"
              />
            </Field>
            <Field label="Role">
              <input
                class="input"
                value={app.role}
                onInput={(e) => patch({ role: e.currentTarget.value })}
                data-testid="application-overview-role"
              />
            </Field>
            <Field label="Location">
              <input
                class="input"
                value={app.location}
                onInput={(e) => patch({ location: e.currentTarget.value })}
                data-testid="application-overview-location"
              />
            </Field>
            <Field label="Salary">
              <input
                class="input"
                value={app.salary}
                onInput={(e) => patch({ salary: e.currentTarget.value })}
                data-testid="application-overview-salary"
              />
            </Field>
            <Field label="Posting URL">
              <div class="row" style={{ gap: 6 }}>
                <input
                  class="input"
                  value={app.sourceUrl}
                  onInput={(e) => patch({ sourceUrl: e.currentTarget.value })}
                  data-testid="application-overview-source-url"
                />
                {app.sourceUrl.trim() && (
                  <a
                    class="btn btn-ghost btn-icon"
                    href={app.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    title="Open original job ad"
                    data-testid="application-overview-source-link"
                  >
                    <IconExternal size={14} />
                  </a>
                )}
              </div>
            </Field>
          </div>
        </div>
      </details>
    </div>
  );
}

/** Decorative pipeline position (saved→offer); the status-bar pill is the control. */
function StageTrack({ stage }: { stage: Stage }) {
  const idx = STAGES.indexOf(stage);
  return (
    <div class="stage-track" aria-hidden="true" style={{ color: `var(--stage-${stage})` }} data-testid="application-overview-stage-track">
      {STAGES.slice(0, 5).map((s, i) => (
        <i key={s} data-filled={i <= idx || undefined} />
      ))}
    </div>
  );
}

function Meta({ app }: { app: { location: string; salary: string; sourceUrl: string } }) {
  const meta = [app.location, app.salary, domainOf(app.sourceUrl)]
    .map((s) => s.trim())
    .filter(Boolean)
    .join(' · ');
  if (!meta) return null;
  return (
    <span class="hint truncate" title={meta} data-testid="application-overview-meta">
      {meta}
    </span>
  );
}

function domainOf(url: string): string {
  try {
    return new URL(url.trim()).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function ToolChip({
  icon,
  label,
  done,
  onClick,
  testId,
}: {
  icon: ComponentChildren;
  label: string;
  done: boolean | undefined;
  onClick: () => void;
  testId: string;
}) {
  return (
    <button class="tool-chip" onClick={onClick} data-testid={testId}>
      {icon}
      <span class="truncate">{label}</span>
      <span class="tool-chip-state" data-done={done || undefined} data-arrow={!done || undefined} data-testid={`${testId}-state`}>
        {done ? <IconCheck size={13} /> : <IconArrow size={13} />}
      </span>
    </button>
  );
}

function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

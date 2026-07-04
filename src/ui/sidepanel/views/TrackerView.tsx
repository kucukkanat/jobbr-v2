import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Button, Field, Modal, EmptyState, Badge, Skeleton } from '@/ui/components/primitives';
import { useToast } from '@/ui/components/toast';
import { IconPlus, IconBoard, IconClock, IconWand, IconExternal } from '@/ui/components/Icon';
import { CompanyLogo } from '@/ui/components/CompanyLogo';
import { useLiveQuery } from '@/ui/hooks/useLiveQuery';
import { applicationRepo, jdRepo } from '@/lib/storage/repos';
import { db } from '@/lib/storage/db';
import { newApplication, STAGE_LABELS } from '@/lib/domain/factories';
import { configStore } from '@/lib/storage/store';
import { addJobFromActiveTab } from '@/ui/lib/jobs';
import { STAGES, type Application, type ID, type Stage } from '@/lib/domain/types';
import { ViewHeader } from './shared';

/** theme.css defines a --stage-* token for every Stage value, so the name maps 1:1. */
const stageTone = (stage: Stage) => `var(--stage-${stage})`;

const DAY_MS = 86_400_000;

export type DueTone = 'overdue' | 'due-soon' | 'upcoming';

export function dueToneFor(iso: string, now = Date.now()): DueTone {
  const t = new Date(iso).getTime();
  return t < now ? 'overdue' : t - now <= DAY_MS ? 'due-soon' : 'upcoming';
}

/** Same thresholds the Compatibility tab uses, so "fit" reads consistently everywhere. */
export function fitTone(score: number): 'success' | 'warning' | 'danger' {
  return score >= 75 ? 'success' : score >= 50 ? 'warning' : 'danger';
}

/** Overdue follow-ups surface first in their column; sort is stable, so repo order holds otherwise. */
export function sortOverdueFirst(apps: Application[], now = Date.now()): Application[] {
  const rank = (a: Application) => (a.nextActionAt != null && dueToneFor(a.nextActionAt, now) === 'overdue' ? 0 : 1);
  return [...apps].sort((a, b) => rank(a) - rank(b));
}

/** Compact "Jun 28"-style label for the date an application was added. */
const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/** Enter/Space activate like a click — but only on the card/row itself, so nested controls keep their native keys. */
const keyActivate = (open: () => void) => (e: KeyboardEvent) => {
  if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
  e.preventDefault();
  open();
};

function DueChip({ at, testId }: { at: string; testId: string }) {
  const tone = dueToneFor(at);
  const badgeTone = tone === 'overdue' ? 'danger' : tone === 'due-soon' ? 'warning' : undefined;
  return (
    <Badge
      tone={badgeTone}
      class="tabular"
      title={tone === 'overdue' ? 'Follow-up overdue' : 'Follow-up due'}
      data-due={tone}
      data-testid={testId}
    >
      <IconClock size={11} /> {shortDate(at)}
    </Badge>
  );
}

function FitChip({ score, testId }: { score: number; testId: string }) {
  return (
    <Badge tone={fitTone(score)} class="tabular" title="Fit score" data-testid={testId}>
      {Math.round(score)}
    </Badge>
  );
}

export function TrackerView({
  onOpen,
}: {
  onOpen: (id: ID, tab?: 'overview' | 'resume' | 'cover' | 'brief' | 'mock') => void;
  initialTab?: string;
}) {
  // No initial value: `undefined` means "still loading", [] means "genuinely empty".
  const apps = useLiveQuery(() => applicationRepo.list(), []);
  // The repo only exposes per-application report lookup; one bulk read keeps the
  // board/list from fanning out a query per card. Rows arrive in primary-key
  // order, so the newest report per application wins the map.
  const reports = useLiveQuery(() => db().compatibilityReports.toArray(), []);
  const fit = useMemo(() => {
    const m = new Map<ID, number>();
    for (const r of reports ?? []) m.set(r.applicationId, r.overallScore);
    return m;
  }, [reports]);
  const toast = useToast();
  const [view, setView] = useState<'board' | 'list'>('board');
  const [creating, setCreating] = useState(false);
  const [adding, setAdding] = useState(false);

  const dueTones = (apps ?? []).flatMap((a) => (a.nextActionAt ? [dueToneFor(a.nextActionAt)] : []));
  const dueCount = dueTones.filter((t) => t !== 'upcoming').length;
  const hasOverdue = dueTones.includes('overdue');

  useEffect(() => {
    void configStore.getUi().then((ui) => setView(ui.trackerView));
  }, []);

  const setViewPersist = (v: 'board' | 'list') => {
    setView(v);
    void configStore.getUi().then((ui) => configStore.setUi({ ...ui, trackerView: v }));
  };

  const addFromPage = async () => {
    setAdding(true);
    try {
      const ui = await configStore.getUi();
      const { appId, posting, created } = await addJobFromActiveTab(ui.jobParseMode);
      toast.success(created ? `Added "${posting.title || posting.company || 'job'}".` : 'This job is already in your tracker.');
      onOpen(appId);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not read this page');
    } finally {
      setAdding(false);
    }
  };

  return (
    <div style={{ padding: 20 }} data-testid="tracker-view">
      <ViewHeader
        title="Tracker"
        subtitle={apps ? `${apps.length} application${apps.length === 1 ? '' : 's'}` : ''}
        actions={
          <>
            <div class="tabs" style={{ width: 150 }} role="tablist" data-testid="tracker-view-toggle">
              <button
                class="tab"
                aria-selected={view === 'board'}
                onClick={() => setViewPersist('board')}
                data-testid="tracker-view-toggle-board"
              >
                Board
              </button>
              <button
                class="tab"
                aria-selected={view === 'list'}
                onClick={() => setViewPersist('list')}
                data-testid="tracker-view-toggle-list"
              >
                List
              </button>
            </div>
            <Button
              size="sm"
              variant="ghost"
              loading={adding}
              onClick={addFromPage}
              title="Parse the job posting in the current tab"
              data-testid="tracker-add-from-page"
            >
              <IconWand size={15} /> From page
            </Button>
            <Button size="sm" variant="primary" onClick={() => setCreating(true)} data-testid="tracker-add-application">
              <IconPlus size={15} /> Add
            </Button>
          </>
        }
      />

      {dueCount > 0 && (
        // Negative top margin tucks this under the ViewHeader subtitle without changing the shared layout API.
        <p
          class="row tabular"
          style={{
            gap: 6,
            margin: 'calc(-1 * var(--s-4)) 0 var(--s-4)',
            fontSize: 'var(--fs-sm)',
            color: hasOverdue ? 'var(--danger)' : 'var(--warning-text)',
          }}
          data-testid="tracker-followups-due"
        >
          <IconClock size={13} /> {dueCount} follow-up{dueCount === 1 ? '' : 's'} due
        </p>
      )}

      {!apps && (
        <div data-testid="tracker-loading">
          <Skeleton block lines={2} />
        </div>
      )}

      {apps && apps.length === 0 && (
        <EmptyState
          icon={<IconBoard size={32} />}
          title="Your pipeline is empty"
          hint="Add an application, or save a posting from the popup while browsing."
          action={
            <Button variant="primary" onClick={() => setCreating(true)} data-testid="tracker-empty-add-application">
              <IconPlus size={15} /> Add application
            </Button>
          }
        />
      )}

      {apps && apps.length > 0 && view === 'board' && <Board apps={apps} fit={fit} onOpen={onOpen} />}
      {apps && apps.length > 0 && view === 'list' && <List apps={apps} fit={fit} onOpen={onOpen} />}

      {creating && (
        <CreateModal
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            onOpen(id);
          }}
        />
      )}
    </div>
  );
}

function Board({ apps, fit, onOpen }: { apps: Application[]; fit: ReadonlyMap<ID, number>; onOpen: (id: ID) => void }) {
  const columns = STAGES.map((stage) => ({ stage, col: sortOverdueFirst(apps.filter((a) => a.stage === stage)) }));
  // The dragged id lives in a ref (read synchronously on drop, before any re-render) while
  // mirrored into state purely to drive visual feedback (dimmed card, highlighted column).
  const dragged = useRef<ID | null>(null);
  const [dragId, setDragId] = useState<ID | null>(null);
  const [overStage, setOverStage] = useState<Stage | null>(null);
  const dragging = dragId != null;

  const startDrag = (id: ID) => {
    dragged.current = id;
    setDragId(id);
  };
  const endDrag = () => {
    dragged.current = null;
    setDragId(null);
    setOverStage(null);
  };
  const dropOn = (stage: Stage) => {
    const id = dragged.current;
    const app = id != null ? apps.find((a) => a.id === id) : undefined;
    // Skip the no-op move onto the origin column so we don't churn updatedAt.
    if (id != null && app && app.stage !== stage) void applicationRepo.setStage(id, stage);
    endDrag();
  };

  return (
    <div
      style={{
        display: 'grid',
        // Empty stages collapse to a header-only strip so populated columns get the width in narrow
        // panels — but while dragging they widen into real drop zones for otherwise-empty stages.
        gridTemplateColumns: columns
          .map(({ col }) => (col.length ? 'minmax(220px, 1fr)' : dragging ? 'minmax(140px, 0.6fr)' : 'auto'))
          .join(' '),
        gap: 12,
        overflowX: 'auto',
        scrollSnapType: 'x proximity',
        paddingBottom: 8,
      }}
      data-testid="tracker-board"
    >
      {columns.map(({ stage, col }) => (
        <div
          key={stage}
          onDragOver={(e) => {
            if (!dragging) return;
            e.preventDefault();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
            setOverStage(stage);
          }}
          onDrop={(e) => {
            e.preventDefault();
            dropOn(stage);
          }}
          style={{
            background: 'var(--surface-2)',
            borderRadius: 'var(--r-lg)',
            padding: 10,
            minHeight: col.length ? 120 : dragging ? 90 : undefined,
            // The hovered column lights up in its own stage colour so the drop target is unambiguous.
            outline: overStage === stage ? `2px dashed ${stageTone(stage)}` : undefined,
            outlineOffset: -2,
            transition: 'outline-color var(--dur) var(--ease)',
          }}
          data-testid={`tracker-board-column-${stage}`}
        >
          <div class="spread" style={{ padding: '2px 4px 10px', gap: 10 }} data-testid={`tracker-board-column-${stage}-header`}>
            <span
              class="row"
              style={{ gap: 6, fontWeight: 600, fontSize: 'var(--fs-sm)', whiteSpace: 'nowrap' }}
              data-testid={`tracker-board-column-${stage}-title`}
            >
              <span class="badge-dot" style={{ color: stageTone(stage) }} />
              {STAGE_LABELS[stage]}
            </span>
            <span class="hint" data-testid={`tracker-board-column-${stage}-count`}>
              {col.length}
            </span>
          </div>
          <div class="col" style={{ gap: 8 }} data-testid={`tracker-board-column-${stage}-cards`}>
            {col.map((a) => (
              <AppCard
                key={a.id}
                app={a}
                fit={a.id != null ? fit.get(a.id) : undefined}
                onOpen={onOpen}
                dragging={a.id != null && a.id === dragId}
                onDragStart={startDrag}
                onDragEnd={endDrag}
              />
            ))}
            {col.length === 0 && dragging && (
              <div
                class="hint"
                style={{
                  textAlign: 'center',
                  padding: '14px 4px',
                  border: '1px dashed var(--border-strong)',
                  borderRadius: 'var(--r-md)',
                }}
                data-testid={`tracker-board-column-${stage}-dropzone`}
              >
                Drop here
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function AppCard({
  app,
  fit,
  onOpen,
  dragging,
  onDragStart,
  onDragEnd,
}: {
  app: Application;
  fit?: number;
  onOpen: (id: ID) => void;
  dragging: boolean;
  onDragStart: (id: ID) => void;
  onDragEnd: () => void;
}) {
  const id = app.id ?? 'new';
  const open = () => app.id != null && onOpen(app.id);
  return (
    <div
      class="card card-hover"
      // Whole card is a drag handle; keep click-to-open and Enter/Space for the keyboard path.
      draggable={app.id != null}
      onDragStart={(e) => {
        if (app.id == null) return;
        // Firefox refuses to start a drag unless dataTransfer carries something.
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', String(app.id));
        }
        onDragStart(app.id);
      }}
      onDragEnd={onDragEnd}
      style={{ padding: 12, cursor: 'grab', opacity: dragging ? 0.5 : 1 }}
      role="button"
      tabIndex={0}
      onClick={open}
      onKeyDown={keyActivate(open)}
      data-testid={`tracker-app-card-${id}`}
    >
      <div class="row" style={{ gap: 10, alignItems: 'flex-start', marginBottom: 8 }} data-testid={`tracker-app-card-${id}-header`}>
        <CompanyLogo company={app.company} sourceUrl={app.sourceUrl} />
        <div class="grow" style={{ minWidth: 0 }}>
          <strong style={{ fontSize: 'var(--fs-sm)', display: 'block' }} data-testid={`tracker-app-card-${id}-role`}>
            {app.role || 'Untitled role'}
          </strong>
          <div class="hint" data-testid={`tracker-app-card-${id}-company`}>
            {app.company && <span>{app.company} · </span>}
            <span data-testid={`tracker-app-card-${id}-added`}>Added {shortDate(app.createdAt)}</span>
          </div>
        </div>
      </div>
      <div class="spread" data-testid={`tracker-app-card-${id}-footer`}>
        <div class="row wrap" style={{ gap: 4 }} data-testid={`tracker-app-card-${id}-badges`}>
          {fit != null && <FitChip score={fit} testId={`tracker-app-card-${id}-fit`} />}
          {app.nextActionAt && <DueChip at={app.nextActionAt} testId={`tracker-app-card-${id}-due`} />}
          {app.resumeOverlayId != null && <Badge data-testid={`tracker-app-card-${id}-resume-badge`}>résumé</Badge>}
          {app.coverLetterId != null && <Badge data-testid={`tracker-app-card-${id}-letter-badge`}>letter</Badge>}
        </div>
        <div class="row" style={{ gap: 2 }} data-testid={`tracker-app-card-${id}-stage-actions`}>
          <select
            class="select"
            style={{ padding: '2px 6px', width: 'auto', fontSize: 'var(--fs-xs)' }}
            value={app.stage}
            title="Set stage"
            aria-label="Stage"
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => app.id != null && void applicationRepo.setStage(app.id, e.currentTarget.value as Stage)}
            data-testid={`tracker-app-card-${id}-stage-select`}
          >
            {STAGES.map((s) => (
              <option key={s} value={s}>
                {STAGE_LABELS[s]}
              </option>
            ))}
          </select>
          {app.sourceUrl.trim() && (
            <a
              class="btn btn-ghost btn-icon btn-sm"
              href={app.sourceUrl}
              target="_blank"
              rel="noreferrer"
              title="Open original job ad"
              // Links are natively draggable; opt out so grabbing here drags the card, not the URL.
              draggable={false}
              onClick={(e) => e.stopPropagation()}
              data-testid={`tracker-app-card-${id}-source-link`}
            >
              <IconExternal size={13} />
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

function List({ apps, fit, onOpen }: { apps: Application[]; fit: ReadonlyMap<ID, number>; onOpen: (id: ID) => void }) {
  return (
    <div class="card" style={{ padding: 0, overflow: 'hidden' }} data-testid="tracker-list">
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--fs-sm)' }}>
        <thead data-testid="tracker-list-head">
          <tr style={{ textAlign: 'left', color: 'var(--text-muted)' }}>
            <th style={th}>Role</th>
            <th style={th}>Company</th>
            <th style={th}>Stage</th>
            <th style={th}>Fit</th>
            <th style={th}>Due</th>
            <th style={th}>Ad</th>
            <th style={th}>Added</th>
            <th style={th}>Updated</th>
          </tr>
        </thead>
        <tbody data-testid="tracker-list-body">
          {apps.map((a) => {
            const rid = a.id ?? 'new';
            const score = a.id != null ? fit.get(a.id) : undefined;
            const open = () => a.id != null && onOpen(a.id);
            return (
              <tr
                key={a.id}
                class="row-hover"
                style={{ cursor: 'pointer', borderTop: '1px solid var(--border)' }}
                role="button"
                tabIndex={0}
                onClick={open}
                onKeyDown={keyActivate(open)}
                data-testid={`tracker-list-row-${rid}`}
              >
                <td style={td} data-testid={`tracker-list-row-${rid}-role-cell`}>
                  <strong data-testid={`tracker-list-row-${rid}-role`}>{a.role || '—'}</strong>
                </td>
                <td style={td} data-testid={`tracker-list-row-${rid}-company`}>
                  <span class="row" style={{ gap: 8 }}>
                    <CompanyLogo company={a.company} sourceUrl={a.sourceUrl} size={20} />
                    <span>{a.company}</span>
                  </span>
                </td>
                <td style={td} data-testid={`tracker-list-row-${rid}-stage-cell`}>
                  <select
                    class="select"
                    style={{ padding: '4px 8px', width: 'auto' }}
                    value={a.stage}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => a.id != null && void applicationRepo.setStage(a.id, e.currentTarget.value as Stage)}
                    data-testid={`tracker-list-row-${rid}-stage`}
                  >
                    {STAGES.map((s) => (
                      <option key={s} value={s}>
                        {STAGE_LABELS[s]}
                      </option>
                    ))}
                  </select>
                </td>
                <td style={td} data-testid={`tracker-list-row-${rid}-fit-cell`}>
                  {score != null ? <FitChip score={score} testId={`tracker-list-row-${rid}-fit`} /> : <span class="hint">—</span>}
                </td>
                <td style={td} data-testid={`tracker-list-row-${rid}-due-cell`}>
                  {a.nextActionAt ? <DueChip at={a.nextActionAt} testId={`tracker-list-row-${rid}-due`} /> : <span class="hint">—</span>}
                </td>
                <td style={td} data-testid={`tracker-list-row-${rid}-source-cell`}>
                  {a.sourceUrl.trim() ? (
                    <a
                      class="btn btn-ghost btn-icon btn-sm"
                      href={a.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      title="Open original job ad"
                      onClick={(e) => e.stopPropagation()}
                      data-testid={`tracker-list-row-${rid}-source-link`}
                    >
                      <IconExternal size={13} />
                    </a>
                  ) : (
                    <span class="hint">—</span>
                  )}
                </td>
                <td style={{ ...td, color: 'var(--text-faint)' }} data-testid={`tracker-list-row-${rid}-added`}>
                  {new Date(a.createdAt).toLocaleDateString()}
                </td>
                <td style={{ ...td, color: 'var(--text-faint)' }} data-testid={`tracker-list-row-${rid}-updated`}>
                  {new Date(a.updatedAt).toLocaleDateString()}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const th = { padding: '10px 14px', fontWeight: 600, fontSize: 'var(--fs-xs)' };
const td = { padding: '10px 14px' };

function CreateModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: ID) => void }) {
  const toast = useToast();
  const [company, setCompany] = useState('');
  const [role, setRole] = useState('');
  const [url, setUrl] = useState('');
  const [location, setLocation] = useState('');
  const [jd, setJd] = useState('');
  const [busy, setBusy] = useState(false);

  const create = async () => {
    if (!company.trim() && !role.trim()) {
      toast.error('Add at least a company or role.');
      return;
    }
    setBusy(true);
    try {
      const id = await applicationRepo.create(newApplication({ company, role, sourceUrl: url, location, stage: 'saved' }));
      if (jd.trim()) {
        const jdId = await jdRepo.create({
          applicationId: id,
          company,
          title: role,
          location,
          text: jd,
          sourceUrl: url,
          capturedAt: new Date().toISOString(),
        });
        await applicationRepo.update(id, { jdSnapshotId: jdId });
      }
      onCreated(id);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Add application"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} data-testid="tracker-create-cancel">
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={create} data-testid="tracker-create-submit">
            Create
          </Button>
        </>
      }
    >
      <div class="grid-2" data-testid="tracker-create-fields">
        <Field label="Company">
          <input class="input" value={company} onInput={(e) => setCompany(e.currentTarget.value)} data-testid="tracker-create-company" />
        </Field>
        <Field label="Role">
          <input class="input" value={role} onInput={(e) => setRole(e.currentTarget.value)} data-testid="tracker-create-role" />
        </Field>
        <Field label="Location">
          <input class="input" value={location} onInput={(e) => setLocation(e.currentTarget.value)} data-testid="tracker-create-location" />
        </Field>
        <Field label="Posting URL">
          <input class="input" value={url} onInput={(e) => setUrl(e.currentTarget.value)} data-testid="tracker-create-url" />
        </Field>
      </div>
      <Field label="Job description" hint="Paste it to enable tailoring, briefs, and mocks for this role.">
        <textarea
          class="textarea"
          rows={6}
          value={jd}
          placeholder="Paste the JD here…"
          onInput={(e) => setJd(e.currentTarget.value)}
          data-testid="tracker-create-jd"
        />
      </Field>
    </Modal>
  );
}

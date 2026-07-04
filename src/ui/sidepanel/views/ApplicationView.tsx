import { useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { Badge, Button, ConfirmDialog, Menu, Spinner, Tabs, type MenuItem } from '@/ui/components/primitives';
import { useToast } from '@/ui/components/toast';
import {
  IconBoard,
  IconBook,
  IconChat,
  IconCheck,
  IconClock,
  IconCopy,
  IconDoc,
  IconDots,
  IconExternal,
  IconShield,
  IconTrash,
  IconUser,
} from '@/ui/components/Icon';
import { CompanyLogo } from '@/ui/components/CompanyLogo';
import { applicationRepo } from '@/lib/storage/repos';
import { STAGES, type Application, type ID, type Stage } from '@/lib/domain/types';
import { STAGE_LABELS } from '@/lib/domain/factories';
import { ViewHeader } from './shared';
import { useAppData, useAppArtifacts, type AppData } from './application/useAppData';
import { OverviewTab } from './application/OverviewTab';
import { ResumeTab } from './application/ResumeTab';
import { CoverLetterTab } from './application/CoverLetterTab';
import { BriefTab } from './application/BriefTab';
import { MockTab } from './application/MockTab';
import { CompatibilityTab } from './application/CompatibilityTab';

export type AppTab = 'overview' | 'fit' | 'resume' | 'cover' | 'brief' | 'mock';

const TABS = [
  { id: 'overview' as const, label: 'Overview', icon: <IconBoard size={15} /> },
  { id: 'fit' as const, label: 'Fit', icon: <IconShield size={15} /> },
  { id: 'resume' as const, label: 'Résumé', icon: <IconDoc size={15} /> },
  { id: 'cover' as const, label: 'Cover letter', icon: <IconUser size={15} /> },
  { id: 'brief' as const, label: 'Brief', icon: <IconBook size={15} /> },
  { id: 'mock' as const, label: 'Mock', icon: <IconChat size={15} /> },
];

export function ApplicationView({
  appId,
  initialTab,
  onBack,
  onNavigateResumes,
}: {
  appId: ID;
  initialTab?: AppTab;
  onBack: () => void;
  onNavigateResumes: () => void;
}) {
  const data = useAppData(appId);
  const artifacts = useAppArtifacts(appId);
  const [tab, setTab] = useState<AppTab>(initialTab ?? 'overview');
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // Lazy-mount, never unmount: unsaved diffs, letter drafts, and live mock
  // streams must survive tab switches. Panels join `visited` on first view
  // and are hidden (not destroyed) when inactive.
  const [visited, setVisited] = useState<readonly AppTab[]>([initialTab ?? 'overview']);
  const selectTab = (t: AppTab) => {
    setVisited((v) => (v.includes(t) ? v : [...v, t]));
    setTab(t);
  };

  if (data.loading)
    return (
      <div style={{ padding: 24 }} data-testid="application-loading">
        <Spinner label="Loading…" />
      </div>
    );
  if (!data.app)
    return (
      <div style={{ padding: 24 }} data-testid="application-not-found">
        <p class="muted" data-testid="application-not-found-message">
          Application not found.
        </p>
        <Button onClick={onBack} data-testid="application-not-found-back">
          Back
        </Button>
      </div>
    );

  const app = data.app;
  const remove = async () => {
    await applicationRepo.remove(appId);
    onBack();
  };

  // A dot marks tabs that already produced output for this application.
  const done: Record<AppTab, boolean> = {
    overview: false,
    fit: artifacts?.report != null,
    resume: artifacts?.resume ?? false,
    cover: artifacts?.cover ?? false,
    brief: artifacts?.brief ?? false,
    mock: artifacts?.mock ?? false,
  };
  const tabs = TABS.map((t) => ({ ...t, dot: done[t.id] }));

  const panels: Record<AppTab, ComponentChildren> = {
    overview: <OverviewTab data={data} artifacts={artifacts} onNavigateTab={selectTab} />,
    fit: <CompatibilityTab data={data} onNavigateResumes={onNavigateResumes} onNavigateTab={selectTab} />,
    resume: <ResumeTab data={data} />,
    cover: <CoverLetterTab data={data} />,
    brief: <BriefTab data={data} />,
    mock: <MockTab data={data} />,
  };

  return (
    <div style={{ padding: 20 }} data-testid="application-view">
      <ViewHeader
        title={app.role || 'Untitled role'}
        subtitle={
          [app.company, app.location]
            .map((s) => s.trim())
            .filter(Boolean)
            .join(' · ') || undefined
        }
        leading={<CompanyLogo company={app.company} sourceUrl={app.sourceUrl} size={32} />}
        onBack={onBack}
      />
      <StatusBar
        app={app}
        updateApp={data.updateApp}
        onOpenOverview={() => selectTab('overview')}
        onDelete={() => setConfirmingDelete(true)}
      />
      <div style={{ marginBottom: 18 }} data-testid="application-tabs-wrapper">
        <Tabs tabs={tabs} active={tab} onChange={selectTab} scroll testId="application-tablist" panelId="application-tab-panel" />
      </div>
      {TABS.filter(({ id }) => visited.includes(id)).map(({ id }) => (
        <div key={id} id={`application-tab-panel-${id}`} role="tabpanel" hidden={id !== tab} data-testid={`application-tab-panel-${id}`}>
          {panels[id]}
        </div>
      ))}
      {confirmingDelete && (
        <ConfirmDialog
          title="Delete application"
          message="Delete this application and all its tailoring, letters, briefs, and mocks?"
          confirmLabel="Delete"
          danger
          onConfirm={remove}
          onCancel={() => setConfirmingDelete(false)}
        />
      )}
    </div>
  );
}

/** Stage, follow-up, and screen-level utilities — one fixed-composition row,
 *  identical at 320px and 600px, visible from every tab. */
function StatusBar({
  app,
  updateApp,
  onOpenOverview,
  onDelete,
}: {
  app: Application;
  updateApp: AppData['updateApp'];
  onOpenOverview: () => void;
  onDelete: () => void;
}) {
  const toast = useToast();
  const due = app.nextActionAt ? new Date(app.nextActionAt) : null;
  const overdue = due != null && due.getTime() < Date.now();
  const sourceUrl = app.sourceUrl.trim();

  const menuItems: ReadonlyArray<MenuItem | 'divider'> = [
    ...(sourceUrl
      ? ([
          { label: 'Open posting', icon: <IconExternal size={14} />, href: sourceUrl, 'data-testid': 'application-header-source-link' },
          {
            label: 'Copy posting link',
            icon: <IconCopy size={14} />,
            onSelect: () => {
              void navigator.clipboard.writeText(sourceUrl).then(() => toast.success('Link copied.'));
            },
            'data-testid': 'application-header-copy-link',
          },
          'divider',
        ] satisfies ReadonlyArray<MenuItem | 'divider'>)
      : []),
    {
      label: 'Delete application…',
      icon: <IconTrash size={14} />,
      danger: true,
      onSelect: onDelete,
      'data-testid': 'application-overview-delete',
    },
  ];

  return (
    <div class="status-bar" data-testid="application-status-bar">
      <StagePill stage={app.stage} onChange={(stage) => void updateApp({ stage })} />
      {app.stage === 'saved' && (
        <Button
          size="sm"
          variant="primary"
          onClick={async () => {
            await updateApp({ stage: 'applied' });
            toast.success('Marked as applied.');
          }}
          data-testid="application-header-mark-applied"
        >
          <IconCheck size={14} /> Mark applied
        </Button>
      )}
      {due && (
        <button
          class="btn-unstyled"
          onClick={onOpenOverview}
          title={`${overdue ? 'Overdue' : 'Due'} — ${app.nextActionNote || 'follow up'}`}
          aria-label={`${overdue ? 'Overdue' : 'Due'} ${due.toLocaleDateString()}${app.nextActionNote ? ` — ${app.nextActionNote}` : ''}`}
          data-due={overdue ? 'overdue' : 'due'}
          data-testid="application-header-due"
        >
          <Badge tone={overdue ? 'danger' : 'info'} class="tabular">
            <IconClock size={12} /> {due.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
          </Badge>
        </button>
      )}
      <span class="grow" />
      <Menu
        label="More actions"
        hideLabel
        icon={<IconDots size={16} />}
        align="end"
        items={menuItems}
        data-testid="application-header-menu"
      />
    </div>
  );
}

/** The single stage control: a badge-shaped menu with radio semantics. */
function StagePill({ stage, onChange }: { stage: Stage; onChange: (s: Stage) => void }) {
  const dot = (s: Stage) => <span class="badge-dot" style={{ color: `var(--stage-${s})` }} />;
  return (
    <Menu
      label={STAGE_LABELS[stage]}
      icon={dot(stage)}
      align="start"
      triggerClass="stage-pill"
      items={STAGES.map((s) => ({
        label: STAGE_LABELS[s],
        icon: dot(s),
        checked: s === stage,
        onSelect: () => onChange(s),
        'data-testid': `application-header-stage-option-${s}`,
      }))}
      data-testid="application-header-stage"
    />
  );
}

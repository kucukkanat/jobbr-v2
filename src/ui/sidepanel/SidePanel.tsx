import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { ToastProvider } from '@/ui/components/toast';
import { Callout } from '@/ui/components/primitives';
import { applicationRepo, resumeRepo } from '@/lib/storage/repos';
import { configStore } from '@/lib/storage/store';
import { keyVault } from '@/lib/storage/vault';
import { documentIsEmpty } from '@/lib/domain/factories';
import { canInject, getActiveTab, sendToContent } from '@/ui/lib/tabs';
import { IconBoard, IconDoc, IconSpark, IconGear, IconArrow, IconEye, IconCheck, IconX } from '@/ui/components/Icon';
import { useTheme } from '@/ui/hooks/useTheme';
import { SIDEPANEL_ROUTE_KEY } from '@/lib/navigation/routes';
import { testId } from '@/ui/lib/testIds';
import { TrackerView } from './views/TrackerView';
import { ApplicationView } from './views/ApplicationView';
import { ResumesView } from './views/ResumesView';
import { SettingsView } from '@/ui/settings/SettingsView';
import type { AppTab } from './views/ApplicationView';
import type { ID } from '@/lib/domain/types';

export type View = 'resumes' | 'tracker' | 'settings';

interface RoutePayload {
  route: string;
  ts: number;
}

/** A stored route older than this is a leftover from a previous session, not an
 *  intentional deep link — ignore it so the smart default landing can apply. */
const ROUTE_FRESHNESS_MS = 15_000;

const CHECKLIST_DISMISSED_KEY = 'onboarding.checklistDismissed';

interface SetupSteps {
  key: boolean;
  resume: boolean;
  job: boolean;
}

function SidePanelInner() {
  useTheme();
  // null until the smart default (or an explicit route) resolves — avoids
  // flashing the wrong surface at returning users whose daily view is the Tracker.
  const [view, setViewState] = useState<View | null>(null);
  const [appId, setAppId] = useState<ID | null>(null);
  const [appTab, setAppTab] = useState<AppTab>('overview');
  const [pillEnabled, setPillEnabled] = useState(true);
  const [banner, setBanner] = useState<string | null>(null);
  const [steps, setSteps] = useState<SetupSteps | null>(null);
  const [checklistDismissed, setChecklistDismissed] = useState(true);
  const routedRef = useRef(false);

  const setView = (v: View) => {
    routedRef.current = true;
    setViewState(v);
    void configStore.getUi().then((ui) => {
      if (ui.lastView !== v) void configStore.setUi({ ...ui, lastView: v });
    });
  };

  // Pick up navigation routed from the popup / options page.
  useEffect(() => {
    const handle = async (payload: RoutePayload | undefined) => {
      if (!payload) return;
      setBanner(null);
      // 'profile' is a legacy route from older surfaces — résumés absorbed it.
      if (payload.route === 'resumes' || payload.route === 'profile') {
        setAppId(null);
        setView('resumes');
        return;
      }
      setView('tracker');
      if (payload.route === 'tracker') {
        setAppId(null);
        return;
      }
      // app:<id> → open that specific application (e.g. after "Add job").
      if (payload.route.startsWith('app:')) {
        const id = Number(payload.route.slice(4));
        if (Number.isFinite(id)) {
          setAppTab('overview');
          setAppId(id);
        }
        return;
      }
      // tailor / prep → deep-link the most recently updated application if any.
      const tab = payload.route === 'tailor' ? 'resume' : 'brief';
      const [latest] = await applicationRepo.list();
      if (latest?.id != null) {
        setAppTab(tab);
        setAppId(latest.id);
      } else {
        setAppId(null);
        setBanner('Add a job first — tailoring and interview prep work per posting.');
      }
    };
    void chrome.storage.local.get(SIDEPANEL_ROUTE_KEY).then((r) => {
      const payload = r[SIDEPANEL_ROUTE_KEY] as RoutePayload | undefined;
      if (payload && Date.now() - payload.ts < ROUTE_FRESHNESS_MS) void handle(payload);
    });
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && changes[SIDEPANEL_ROUTE_KEY]) void handle(changes[SIDEPANEL_ROUTE_KEY].newValue as RoutePayload);
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }, []);

  // Smart default landing: last-used view, else Tracker once data exists.
  useEffect(() => {
    void (async () => {
      const ui = await configStore.getUi();
      const fallback =
        ui.lastView && ui.lastView !== 'settings' ? ui.lastView : (await applicationRepo.list()).length > 0 ? 'tracker' : 'resumes';
      if (!routedRef.current) setViewState((v) => v ?? fallback);
    })();
  }, []);

  useEffect(() => {
    void configStore.getUi().then((ui) => {
      setPillEnabled(ui.floatingPillEnabled);
      if (ui.floatingPillEnabled) void ensurePillInjected();
    });
    return configStore.onChange((key) => {
      if (key === 'cfg.ui')
        void configStore.getUi().then((ui) => {
          setPillEnabled(ui.floatingPillEnabled);
          if (ui.floatingPillEnabled) void ensurePillInjected();
        });
    });
  }, []);

  // Setup checklist: recomputed per view change (cheap local reads) until done.
  useEffect(() => {
    void (async () => {
      const dismissed = await chrome.storage.local.get(CHECKLIST_DISMISSED_KEY);
      setChecklistDismissed(Boolean(dismissed[CHECKLIST_DISMISSED_KEY]));
      const [hasKey, masters, apps] = await Promise.all([keyVault.has(), resumeRepo.listMasters(), applicationRepo.list()]);
      setSteps({
        key: hasKey,
        resume: masters.some((m) => !documentIsEmpty(m)),
        job: apps.length > 0,
      });
    })();
  }, [view]);

  const nav = (v: View) => {
    setAppId(null);
    setBanner(null);
    setView(v);
  };

  const openApp = (id: ID, tab: typeof appTab = 'overview') => {
    setBanner(null);
    setAppId(id);
    setAppTab(tab);
  };

  const togglePill = async () => {
    const ui = await configStore.getUi();
    const next = { ...ui, floatingPillEnabled: !ui.floatingPillEnabled };
    setPillEnabled(next.floatingPillEnabled);
    await configStore.setUi(next);
    if (next.floatingPillEnabled) await ensurePillInjected();
  };

  const dismissChecklist = () => {
    setChecklistDismissed(true);
    void chrome.storage.local.set({ [CHECKLIST_DISMISSED_KEY]: true });
  };

  const showChecklist = steps != null && !checklistDismissed && !(steps.key && steps.resume && steps.job) && view !== 'settings';

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 64px', height: '100vh', overflow: 'hidden' }} data-testid="sidepanel">
      <main style={{ overflow: 'auto', height: '100vh' }} data-testid="sidepanel-main">
        {showChecklist && steps && (
          <div style={{ padding: '16px 20px 0' }} data-testid="sidepanel-checklist">
            <Callout
              tone="accent"
              icon={<IconSpark size={16} />}
              title="Get set up"
              action={
                <button
                  class="btn btn-ghost btn-icon btn-sm"
                  aria-label="Dismiss checklist"
                  onClick={dismissChecklist}
                  data-testid="sidepanel-checklist-dismiss"
                >
                  <IconX size={14} />
                </button>
              }
            >
              <ul class="checklist">
                <ChecklistItem done={steps.key} label="Add your AI provider key" onClick={() => nav('settings')} id="key" />
                <ChecklistItem done={steps.resume} label="Add a résumé (import or build one)" onClick={() => nav('resumes')} id="resume" />
                <ChecklistItem done={steps.job} label="Save your first job" onClick={() => nav('tracker')} id="job" />
              </ul>
            </Callout>
          </div>
        )}
        {banner && view === 'tracker' && (
          <div style={{ padding: '16px 20px 0' }} data-testid="sidepanel-route-banner">
            <Callout tone="info">{banner}</Callout>
          </div>
        )}
        {view === 'tracker' && appId == null && <TrackerView onOpen={openApp} initialTab={appTab} />}
        {view === 'tracker' && appId != null && (
          <ApplicationView appId={appId} initialTab={appTab} onBack={() => setAppId(null)} onNavigateResumes={() => nav('resumes')} />
        )}
        {view === 'resumes' && <ResumesView />}
        {view === 'settings' && (
          <div data-testid="settings-panel">
            <div
              class="spread"
              style={{
                padding: '14px 16px',
                borderBottom: '1px solid var(--border)',
                position: 'sticky',
                top: 0,
                background: 'var(--bg)',
                zIndex: 5,
              }}
              data-testid="settings-panel-header"
            >
              <h2 style={{ fontSize: 'var(--fs-xl)' }} data-testid="settings-panel-title">
                Settings
              </h2>
              <button
                class="btn btn-ghost btn-sm"
                onClick={() => chrome.runtime.openOptionsPage()}
                title="Open full settings page"
                data-testid="settings-panel-full-page"
              >
                Full page <IconArrow size={14} />
              </button>
            </div>
            <SettingsView variant="panel" />
          </div>
        )}
      </main>

      <nav
        style={{
          borderLeftWidth: 1,
          borderLeftStyle: 'solid',
          borderLeftColor: 'var(--border)',
          background: 'var(--bg-elevated)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          padding: '14px 0',
          gap: 6,
        }}
        data-testid="sidepanel-rail"
      >
        <div
          style={{
            display: 'grid',
            placeItems: 'center',
            width: 36,
            height: 36,
            borderRadius: 10,
            background: 'var(--accent-soft)',
            color: 'var(--accent)',
            marginBottom: 10,
          }}
          data-testid="sidepanel-brand"
        >
          <IconSpark size={20} />
        </div>
        <RailButton icon={<IconDoc />} label="Résumés" active={view === 'resumes'} onClick={() => nav('resumes')} />
        <RailButton icon={<IconBoard />} label="Tracker" active={view === 'tracker'} onClick={() => nav('tracker')} />
        <div class="grow" />
        <RailButton
          icon={<IconEye />}
          label="Overlay"
          pressed={pillEnabled}
          onClick={() => void togglePill()}
          title="Floating on-page assistant — add jobs, autofill, and check fit right on the job page"
        />
        <RailButton icon={<IconGear />} label="Settings" active={view === 'settings'} onClick={() => nav('settings')} />
      </nav>
    </div>
  );
}

async function ensurePillInjected(): Promise<void> {
  try {
    if (!chrome.tabs?.query || !chrome.scripting?.executeScript) return;
    const tab = await getActiveTab();
    if (tab?.id == null || !canInject(tab)) return;
    await sendToContent(tab.id, { type: 'copilot:detect' });
  } catch {
    /* Some pages cannot be scripted; declared job-board content scripts still run automatically. */
  }
}

function ChecklistItem({ done, label, onClick, id }: { done: boolean; label: string; onClick: () => void; id: string }) {
  return (
    <li class="checklist-item" data-done={done} data-testid={`sidepanel-checklist-${id}`}>
      <IconCheck size={14} style={{ color: done ? undefined : 'var(--border-strong)', flex: 'none' }} />
      {done ? (
        <span>{label}</span>
      ) : (
        <button
          class="btn-unstyled"
          style={{ color: 'var(--accent)', cursor: 'pointer' }}
          onClick={onClick}
          data-testid={`sidepanel-checklist-${id}-go`}
        >
          {label}
        </button>
      )}
    </li>
  );
}

function RailButton({
  icon,
  label,
  active,
  pressed,
  onClick,
  title,
}: {
  icon: ComponentChildren;
  label: string;
  active?: boolean;
  /** When set, the button is an on/off toggle (aria-pressed + dot), not a view selector. */
  pressed?: boolean;
  onClick: () => void;
  title?: string;
}) {
  return (
    <button
      class="btn btn-ghost"
      title={title ?? label}
      aria-label={label}
      aria-pressed={pressed}
      onClick={onClick}
      data-testid={testId('rail-button', label)}
      style={{
        position: 'relative',
        flexDirection: 'column',
        gap: 3,
        width: 52,
        height: 52,
        fontSize: 10,
        fontWeight: 600,
        color: (pressed ?? active) ? 'var(--accent)' : 'var(--text-muted)',
        background: active ? 'var(--accent-soft)' : 'transparent',
      }}
    >
      {pressed != null && (
        <span
          style={{
            position: 'absolute',
            top: 6,
            right: 6,
            width: 6,
            height: 6,
            borderRadius: 999,
            background: pressed ? 'var(--accent)' : 'var(--border-strong)',
          }}
          data-testid={testId('rail-toggle-dot', label)}
        />
      )}
      <span data-testid={testId('rail-button-icon', label)}>{icon}</span>
      <span data-testid={testId('rail-button-label', label)}>{label}</span>
    </button>
  );
}

export function SidePanel() {
  return (
    <ToastProvider>
      <SidePanelInner />
    </ToastProvider>
  );
}

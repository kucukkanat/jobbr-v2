import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { ToastProvider, useToast } from '@/ui/components/toast';
import { Button, Spinner, Badge, Callout, IconTile } from '@/ui/components/primitives';
import {
  IconBoard,
  IconDoc,
  IconChat,
  IconWand,
  IconGear,
  IconShield,
  IconSpark,
  IconCheck,
  IconPlus,
  IconBolt,
} from '@/ui/components/Icon';
import { useTheme } from '@/ui/hooks/useTheme';
import { keyVault } from '@/lib/storage/vault';
import { resumeRepo } from '@/lib/storage/repos';
import { documentIsEmpty } from '@/lib/domain/factories';
import { configStore, type JobParseMode } from '@/lib/storage/store';
import { formatCost } from '@/lib/ai/cost';
import { getActiveTab, sendToContent, openSidePanel, canInject } from '@/ui/lib/tabs';
import { addJobFromActiveTab, persistPosting } from '@/ui/lib/jobs';
import { testId } from '@/ui/lib/testIds';
import { PENDING_CAPTURE_KEY, type PendingCapture } from '@/lib/content/protocol';
import type { CapturedPosting } from '@/lib/content/capture';

function PopupInner() {
  useTheme();
  const toast = useToast();
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const [spend, setSpend] = useState(0);
  const [fillable, setFillable] = useState<number | null>(null);
  const [pending, setPending] = useState<PendingCapture | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [parseMode, setParseMode] = useState<JobParseMode>('programmatic');
  const [resumeReady, setResumeReady] = useState(false);
  const parseTabsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void keyVault.has().then(setHasKey);
    void resumeRepo.listMasters().then((masters) => setResumeReady(masters.some((m) => !documentIsEmpty(m))));
    void configStore.getUi().then((ui) => setParseMode(ui.jobParseMode));
    void configStore.getSpend().then((s) => setSpend(s.totalUsd));
    void chrome.storage.local.get(PENDING_CAPTURE_KEY).then((r) => setPending((r[PENDING_CAPTURE_KEY] as PendingCapture) ?? null));
    void (async () => {
      const tab = await getActiveTab();
      if (tab?.id != null && canInject(tab)) {
        try {
          const res = await sendToContent(tab.id, { type: 'copilot:detect' });
          if (res.ok && res.type === 'detect') setFillable(res.fillable);
        } catch {
          setFillable(null);
        }
      }
    })();
  }, []);

  const go = async (route: string) => {
    await openSidePanel(route);
    window.close();
  };

  const autofill = async () => {
    const tab = await getActiveTab();
    if (tab?.id == null) return;
    setBusy('autofill');
    try {
      const res = await sendToContent(tab.id, { type: 'copilot:autofill' });
      if (res.ok && res.type === 'autofill') {
        toast.success(`Filled ${res.report.filled} field${res.report.filled === 1 ? '' : 's'}. Review, then submit.`);
      } else if (!res.ok) {
        toast.error(res.error);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Autofill failed');
    } finally {
      setBusy(null);
    }
  };

  const logPending = async (posting: CapturedPosting) => {
    setBusy('log');
    try {
      await persistPosting(posting, 'applied');
      await chrome.storage.local.remove(PENDING_CAPTURE_KEY);
      chrome.action?.setBadgeText?.({ text: '' });
      setPending(null);
      toast.success('Logged to your tracker.');
    } finally {
      setBusy(null);
    }
  };

  // The toggle looks sticky, so it should be: persist the choice as the new
  // default instead of silently resetting on every popup open.
  const chooseParseMode = (mode: JobParseMode) => {
    setParseMode(mode);
    void configStore.getUi().then((ui) => configStore.setUi({ ...ui, jobParseMode: mode }));
  };

  // Roving tabs: arrows select + move focus (mirrors the Tabs primitive).
  const onParseModeKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const next: JobParseMode = parseMode === 'ai' ? 'programmatic' : 'ai';
    chooseParseMode(next);
    parseTabsRef.current?.querySelector<HTMLButtonElement>(`[data-testid="popup-parse-mode-${next === 'ai' ? 'ai' : 'fast'}"]`)?.focus();
  };

  // "Add job": parse the current page (programmatically per-site, or with AI)
  // and save it to the tracker. Mode comes from settings but can be overridden
  // on the fly via the toggle below the button.
  const addJob = async () => {
    if (parseMode === 'ai' && hasKey === false) {
      toast.error('Add your API key to use AI parsing, or switch to Fast.');
      return;
    }
    setBusy('addjob');
    try {
      const { appId, posting, created } = await addJobFromActiveTab(parseMode);
      toast.success(
        created ? `Added "${posting.title || posting.company || 'job'}" to your tracker.` : 'This job is already in your tracker.',
      );
      await openSidePanel(`app:${appId}`);
      window.close();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not read this page');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div style={{ width: 360, padding: 16 }} data-testid="popup">
      <header class="spread" style={{ marginBottom: 14 }} data-testid="popup-header">
        <div class="row" style={{ gap: 8 }} data-testid="popup-brand">
          <div style={{ flex: 'none' }} data-testid="popup-brand-icon">
            <IconTile size={30} icon={<IconSpark size={18} />} />
          </div>
          <div>
            <div style={{ fontWeight: 700, letterSpacing: '-0.01em' }} data-testid="popup-brand-title">
              Copilot
            </div>
            <div class="hint" data-testid="popup-brand-subtitle">
              Your search, your keys.
            </div>
          </div>
        </div>
        <Button
          variant="ghost"
          size="sm"
          class="btn-icon"
          onClick={() => chrome.runtime.openOptionsPage()}
          aria-label="Settings"
          data-testid="popup-settings"
        >
          <IconGear />
        </Button>
      </header>

      {hasKey === false && (
        <div style={{ marginBottom: 12 }} data-testid="popup-setup-card">
          <Callout
            tone="accent"
            // Title lives in the icon slot so the legacy testid keeps its icon+text row.
            icon={
              <div class="row" style={{ gap: 8 }} data-testid="popup-setup-title">
                <IconShield size={18} />
                <strong>Finish setup</strong>
              </div>
            }
            action={
              <Button variant="primary" class="btn-block" onClick={() => chrome.runtime.openOptionsPage()} data-testid="popup-setup-key">
                Set up your key
              </Button>
            }
          >
            <p class="muted" style={{ margin: '0 0 8px' }} data-testid="popup-setup-copy">
              Add your AI provider key to unlock tailoring, prep, and smart autofill.
            </p>
            <ul class="checklist" data-testid="popup-setup-checklist">
              {/* Card only renders keyless, so the key step is by definition undone. */}
              <li class="checklist-item" data-done="false" data-testid="popup-setup-step-key">
                <IconCheck size={13} /> Add your AI provider key
              </li>
              <li class="checklist-item" data-done={resumeReady ? 'true' : 'false'} data-testid="popup-setup-step-resume">
                <IconCheck size={13} /> Add a résumé
              </li>
            </ul>
          </Callout>
        </div>
      )}

      {pending && (
        <div style={{ marginBottom: 12 }} data-testid="popup-pending-card">
          <Callout
            tone="info"
            // Full-width header in the icon slot keeps the badge right-aligned.
            icon={
              <div class="spread" style={{ flex: 1 }} data-testid="popup-pending-header">
                <strong>Log this application?</strong>
                <Badge>detected</Badge>
              </div>
            }
            action={
              <div class="row" style={{ gap: 8 }} data-testid="popup-pending-actions">
                <Button
                  variant="primary"
                  size="sm"
                  loading={busy === 'log'}
                  onClick={() => logPending(pending.posting)}
                  data-testid="popup-pending-log"
                >
                  <IconCheck size={15} /> Log it
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    void chrome.storage.local.remove(PENDING_CAPTURE_KEY);
                    chrome.action?.setBadgeText?.({ text: '' });
                    setPending(null);
                  }}
                  data-testid="popup-pending-dismiss"
                >
                  Dismiss
                </Button>
              </div>
            }
          >
            <div data-testid="popup-pending-title">{pending.posting.title || 'Role'}</div>
            <div class="hint" data-testid="popup-pending-company">
              {pending.posting.company}
            </div>
          </Callout>
        </div>
      )}

      <div class="col" style={{ gap: 8 }} data-testid="popup-quick-actions">
        <div class="card" style={{ padding: 12 }} data-testid="popup-add-job-card">
          <button
            class="row"
            style={{
              gap: 12,
              textAlign: 'left',
              width: '100%',
              background: 'transparent',
              border: 0,
              padding: 0,
              cursor: 'pointer',
              color: 'inherit',
            }}
            onClick={addJob}
            data-testid="popup-add-job"
          >
            <div style={{ flex: 'none' }} data-testid="popup-add-job-icon">
              <IconTile icon={busy === 'addjob' ? <Spinner /> : <IconPlus />} />
            </div>
            <div class="grow" data-testid="popup-add-job-copy">
              <div style={{ fontWeight: 600 }} data-testid="popup-add-job-title">
                Add job
              </div>
              <div class="hint" data-testid="popup-add-job-subtitle">
                Parse this page → save to tracker
              </div>
            </div>
          </button>
          <div class="row" style={{ gap: 6, marginTop: 10 }} data-testid="popup-parse-mode">
            <span class="hint" style={{ flex: 'none' }} data-testid="popup-parse-mode-label">
              Parse with
            </span>
            <div
              ref={parseTabsRef}
              class="tabs"
              style={{ flex: 1 }}
              role="tablist"
              onKeyDown={onParseModeKey}
              data-testid="popup-parse-mode-tablist"
            >
              <button
                class="tab"
                role="tab"
                aria-selected={parseMode === 'programmatic'}
                tabIndex={parseMode === 'programmatic' ? 0 : -1}
                onClick={() => chooseParseMode('programmatic')}
                title="Fast, on-device, no AI cost"
                data-testid="popup-parse-mode-fast"
              >
                Fast
              </button>
              <button
                class="tab"
                role="tab"
                aria-selected={parseMode === 'ai'}
                tabIndex={parseMode === 'ai' ? 0 : -1}
                onClick={() => chooseParseMode('ai')}
                title="Use AI to clean up the fields"
                data-testid="popup-parse-mode-ai"
              >
                AI
              </button>
            </div>
          </div>
        </div>

        <QuickAction
          icon={<IconWand />}
          title="Autofill this page"
          // Heuristics fill without a key (the engine treats the AI fallback as
          // best-effort), so never gate the action — just nudge toward a key.
          subtitle={
            hasKey === false
              ? 'Add a key for smarter field mapping'
              : fillable != null
                ? `${fillable} field${fillable === 1 ? '' : 's'} detected`
                : 'You review & submit'
          }
          onClick={autofill}
          loading={busy === 'autofill'}
        />
      </div>

      <div class="divider" data-testid="popup-divider" />

      <div class="col" style={{ gap: 6 }} data-testid="popup-nav">
        <NavRow icon={<IconBoard />} label="Tracker" onClick={() => go('tracker')} />
        <NavRow icon={<IconDoc />} label="Résumés" onClick={() => go('resumes')} />
        <NavRow icon={<IconDoc />} label="Tailor résumé & cover letter" onClick={() => go('tailor')} />
        <NavRow icon={<IconChat />} label="Interview prep & mock" onClick={() => go('prep')} />
      </div>

      <footer class="spread" style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border)' }} data-testid="popup-footer">
        <span class="hint row" style={{ gap: 5 }} data-testid="popup-spend-label">
          <IconBolt size={13} /> Total spend
        </span>
        <span class="mono" style={{ fontSize: 'var(--fs-sm)' }} data-testid="popup-spend-value">
          {formatCost(spend)}
        </span>
      </footer>
    </div>
  );
}

function QuickAction({
  icon,
  title,
  subtitle,
  onClick,
  loading,
  disabled,
}: {
  icon: ComponentChildren;
  title: string;
  subtitle: string;
  onClick: () => void;
  loading?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      class="card card-hover row"
      style={{ gap: 12, textAlign: 'left', width: '100%', opacity: disabled ? 0.5 : 1, cursor: disabled ? 'not-allowed' : 'pointer' }}
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      data-testid={testId('popup-quick-action', title)}
    >
      <div style={{ flex: 'none' }} data-testid={testId('popup-quick-action-icon', title)}>
        <IconTile icon={loading ? <Spinner /> : icon} />
      </div>
      <div class="grow" data-testid={testId('popup-quick-action-copy', title)}>
        <div style={{ fontWeight: 600 }} data-testid={testId('popup-quick-action-title', title)}>
          {title}
        </div>
        <div class="hint" data-testid={testId('popup-quick-action-subtitle', title)}>
          {subtitle}
        </div>
      </div>
    </button>
  );
}

function NavRow({ icon, label, onClick }: { icon: ComponentChildren; label: string; onClick: () => void }) {
  return (
    <button
      class="btn btn-ghost"
      style={{ justifyContent: 'flex-start', width: '100%', gap: 10 }}
      onClick={onClick}
      data-testid={testId('popup-nav-row', label)}
    >
      <span style={{ color: 'var(--text-muted)' }} data-testid={testId('popup-nav-row-icon', label)}>
        {icon}
      </span>
      <span data-testid={testId('popup-nav-row-label', label)}>{label}</span>
    </button>
  );
}

export function Popup() {
  return (
    <ToastProvider>
      <PopupInner />
    </ToastProvider>
  );
}

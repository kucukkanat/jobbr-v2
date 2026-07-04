import { useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { IconShield, IconBolt, IconWand, IconDownload, IconGear } from '@/ui/components/Icon';
import { ProviderSection } from './sections/ProviderSection';
import { RoutingSection } from './sections/RoutingSection';
import { PromptsSection } from './sections/PromptsSection';
import { SpendSection } from './sections/SpendSection';
import { DataSection } from './sections/DataSection';
import { AppearanceSection } from './sections/AppearanceSection';
import { testId } from '@/ui/lib/testIds';

export type SettingsSection = 'provider' | 'routing' | 'prompts' | 'spend' | 'data' | 'appearance';

const NAV: Array<{ id: SettingsSection; label: string; short: string; icon: ComponentChildren }> = [
  { id: 'provider', label: 'Provider & key', short: 'Provider', icon: <IconShield size={16} /> },
  { id: 'routing', label: 'Model routing', short: 'Routing', icon: <IconBolt size={16} /> },
  { id: 'prompts', label: 'Prompts', short: 'Prompts', icon: <IconWand size={16} /> },
  { id: 'spend', label: 'Usage & spend', short: 'Spend', icon: <IconBolt size={16} /> },
  { id: 'data', label: 'Backup & data', short: 'Backup', icon: <IconDownload size={16} /> },
  { id: 'appearance', label: 'Appearance', short: 'Appearance', icon: <IconGear size={16} /> },
];

function Body({ section }: { section: SettingsSection }) {
  switch (section) {
    case 'provider':
      return <ProviderSection />;
    case 'routing':
      return <RoutingSection />;
    case 'prompts':
      return <PromptsSection />;
    case 'spend':
      return <SpendSection />;
    case 'data':
      return <DataSection />;
    case 'appearance':
      return <AppearanceSection />;
  }
}

/**
 * Shared settings UI used both as the full-page options ('page') and embedded
 * inside the side panel ('panel'). The panel variant uses a compact, scrollable
 * segmented nav so it works at the side panel's narrow, resizable width.
 */
export function SettingsView({ variant = 'page', initial = 'provider' }: { variant?: 'page' | 'panel'; initial?: SettingsSection }) {
  const [section, setSection] = useState<SettingsSection>(initial);

  if (variant === 'panel') {
    return (
      <div style={{ padding: '16px 16px 28px' }} data-testid="settings-panel-view">
        <div class="seg tabs-scroll" role="tablist" style={{ marginBottom: 20 }} data-testid="settings-panel-tablist">
          {NAV.map((n) => (
            <button
              key={n.id}
              role="tab"
              aria-selected={section === n.id}
              onClick={() => setSection(n.id)}
              data-testid={`settings-panel-tab-${n.id}`}
            >
              {n.short}
            </button>
          ))}
        </div>
        <div data-testid={`settings-section-${section}`}>
          <Body section={section} />
        </div>
      </div>
    );
  }

  // Full-page layout — sidebar collapses above the content on narrow viewports.
  return (
    <div class="settings-page" data-testid="settings-page">
      <aside class="settings-aside" data-testid="settings-aside">
        <nav class="settings-nav" data-testid="settings-nav">
          {NAV.map((n) => (
            <button
              key={n.id}
              class="btn btn-ghost"
              onClick={() => setSection(n.id)}
              data-testid={testId('settings-nav-button', n.label)}
              style={{
                justifyContent: 'flex-start',
                gap: 10,
                color: section === n.id ? 'var(--accent)' : 'var(--text-muted)',
                background: section === n.id ? 'var(--accent-soft)' : 'transparent',
              }}
            >
              {n.icon}
              {n.label}
            </button>
          ))}
        </nav>
        <div
          class="card settings-privacy"
          style={{ fontSize: 'var(--fs-xs)', background: 'var(--surface-2)' }}
          data-testid="settings-privacy"
        >
          <div class="row" style={{ gap: 6, marginBottom: 6, color: 'var(--text-muted)' }} data-testid="settings-privacy-title">
            <IconShield size={14} /> <strong>Local-only</strong>
          </div>
          Your data and key never leave this machine. The only network traffic is your own provider calls.
        </div>
      </aside>
      <main class="settings-main" data-testid="settings-main">
        <Body section={section} />
      </main>
    </div>
  );
}

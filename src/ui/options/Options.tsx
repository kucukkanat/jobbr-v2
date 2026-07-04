import { ToastProvider } from '@/ui/components/toast';
import { IconSpark } from '@/ui/components/Icon';
import { IconTile } from '@/ui/components/primitives';
import { useTheme } from '@/ui/hooks/useTheme';
import { SettingsView } from '@/ui/settings/SettingsView';

function OptionsInner() {
  useTheme();
  return (
    <div data-testid="options-page">
      <header
        class="row"
        style={{ gap: 10, padding: '14px 20px', borderBottom: '1px solid var(--border)', background: 'var(--bg-elevated)' }}
        data-testid="options-header"
      >
        {/* Wrapper keeps the existing testid — IconTile pins its own. */}
        <div data-testid="options-brand-icon">
          <IconTile size={30} icon={<IconSpark size={18} />} />
        </div>
        <div data-testid="options-brand-copy">
          <div style={{ fontWeight: 700, lineHeight: 1.1 }} data-testid="options-brand-name">
            Job-Seeker Copilot
          </div>
          <div class="hint" data-testid="options-brand-subtitle">
            Settings
          </div>
        </div>
      </header>
      <SettingsView variant="page" />
    </div>
  );
}

export function Options() {
  return (
    <ToastProvider>
      <OptionsInner />
    </ToastProvider>
  );
}

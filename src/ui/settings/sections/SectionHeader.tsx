import type { ComponentChildren } from 'preact';
import { testId } from '@/ui/lib/testIds';

export function SectionHeader({ icon, title, subtitle }: { icon: ComponentChildren; title: string; subtitle?: string }) {
  return (
    <header style={{ marginBottom: 28 }} data-testid={testId('settings-section-header', title)}>
      <div class="row" style={{ gap: 10, marginBottom: 4 }} data-testid={testId('settings-section-header-row', title)}>
        <span style={{ color: 'var(--accent)' }} data-testid={testId('settings-section-header-icon', title)}>
          {icon}
        </span>
        <h2 data-testid={testId('settings-section-header-title', title)}>{title}</h2>
      </div>
      {subtitle && (
        <p class="muted" style={{ margin: 0, maxWidth: 600 }} data-testid={testId('settings-section-header-subtitle', title)}>
          {subtitle}
        </p>
      )}
    </header>
  );
}

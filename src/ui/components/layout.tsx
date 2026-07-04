/** Generic view-layout primitives shared across every surface (header + section). */
import type { ComponentChildren } from 'preact';
import { IconArrowLeft } from './Icon';
import { testId } from '@/ui/lib/testIds';

export function ViewHeader({
  title,
  subtitle,
  actions,
  leading,
  onBack,
}: {
  title: string;
  subtitle?: string;
  actions?: ComponentChildren;
  /** Identity mark (e.g. CompanyLogo) between the back button and the title. */
  leading?: ComponentChildren;
  onBack?: () => void;
}) {
  return (
    <header class="spread wrap" style={{ marginBottom: 'var(--s-5)', gap: 'var(--s-3)' }} data-testid={testId('view-header', title)}>
      {/* Identity row: every sibling but the title block is flex:none, so it can truncate but never wrap or overlap. */}
      <div class="row" style={{ gap: 'var(--s-2)', minWidth: 0, flex: '1 1 auto' }}>
        {onBack && (
          <button class="btn btn-ghost btn-icon" onClick={onBack} aria-label="Back" data-testid={testId('view-header-back', title)}>
            <IconArrowLeft />
          </button>
        )}
        {leading}
        <div style={{ minWidth: 0 }}>
          <h2 class="clamp-2" style={{ fontSize: 'var(--fs-2xl)' }} title={title} data-testid={testId('view-header-title', title)}>
            {title}
          </h2>
          {subtitle && (
            <p class="hint truncate" style={{ margin: '2px 0 0' }} title={subtitle} data-testid={testId('view-header-subtitle', title)}>
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {actions && (
        <div class="row" style={{ gap: 'var(--s-2)', flex: 'none' }} data-testid={testId('view-header-actions', title)}>
          {actions}
        </div>
      )}
    </header>
  );
}

export function Section({
  title,
  subtitle,
  action,
  children,
}: {
  title: string;
  subtitle?: string;
  action?: ComponentChildren;
  children: ComponentChildren;
}) {
  return (
    <section style={{ marginBottom: 'var(--s-5)' }} data-testid={testId('section', title)}>
      <div class="spread wrap" style={{ marginBottom: 'var(--s-3)' }} data-testid={testId('section-header', title)}>
        <div>
          {/* h3 default is --fs-lg via theme.css */}
          <h3 data-testid={testId('section-title', title)}>{title}</h3>
          {subtitle && (
            <p class="hint" style={{ margin: '2px 0 0' }} data-testid={testId('section-subtitle', title)}>
              {subtitle}
            </p>
          )}
        </div>
        {action && <div data-testid={testId('section-action', title)}>{action}</div>}
      </div>
      <div data-testid={testId('section-body', title)}>{children}</div>
    </section>
  );
}

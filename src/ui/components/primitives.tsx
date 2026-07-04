import type { ComponentChildren, JSX } from 'preact';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { IconCheck, IconChevronDown, IconX } from './Icon';
import { testId } from '@/ui/lib/testIds';

type ButtonProps = JSX.HTMLAttributes<HTMLButtonElement> & {
  variant?: 'default' | 'primary' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
  loading?: boolean;
  disabled?: boolean;
  'data-testid'?: string;
};

export function Button({
  variant = 'default',
  size = 'md',
  loading,
  disabled,
  children,
  class: cls,
  'data-testid': dataTestId,
  ...rest
}: ButtonProps) {
  const classes = [
    'btn',
    variant === 'primary' && 'btn-primary',
    variant === 'ghost' && 'btn-ghost',
    variant === 'danger' && 'btn-danger',
    size === 'sm' && 'btn-sm',
    cls,
  ]
    .filter(Boolean)
    .join(' ');
  const fallbackTestId =
    typeof rest['aria-label'] === 'string'
      ? testId('button', rest['aria-label'])
      : typeof rest.title === 'string'
        ? testId('button', rest.title)
        : 'button';
  return (
    <button class={classes} disabled={loading || disabled} data-testid={dataTestId ?? fallbackTestId} {...rest}>
      {loading && <span class="spinner" />}
      {children}
    </button>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div class="row" style={{ gap: 8 }} data-testid={label ? testId('spinner', label) : 'spinner'}>
      <span class="spinner" data-testid={label ? testId('spinner-icon', label) : 'spinner-icon'} />
      {label && (
        <span class="muted" data-testid={testId('spinner-label', label)}>
          {label}
        </span>
      )}
    </div>
  );
}

const SEMANTIC_TONES = ['success', 'warning', 'danger', 'info', 'accent'] as const;
type SemanticTone = (typeof SEMANTIC_TONES)[number];

type BadgeProps = JSX.HTMLAttributes<HTMLSpanElement> & {
  children: ComponentChildren;
  /** Semantic names map to theme tokens + soft tint; any other string is a raw CSS color (legacy). */
  tone?: SemanticTone | (string & {});
};

export function Badge({ children, tone, class: cls, ...rest }: BadgeProps) {
  const semantic = SEMANTIC_TONES.find((t) => t === tone);
  const style = semantic
    ? { color: `var(--${semantic})`, background: `var(--${semantic}-soft)`, borderColor: 'transparent' }
    : tone
      ? { color: tone, borderColor: tone }
      : undefined;
  return (
    <span class={['badge', cls].filter(Boolean).join(' ')} style={style} data-testid="badge" {...rest}>
      {children}
    </span>
  );
}

export function Field({ label, hint, children }: { label?: string; hint?: string; children: ComponentChildren }) {
  const id = label ? testId('field', label) : 'field';
  return (
    <label class="field" data-testid={id}>
      {label && (
        <span class="label" data-testid={`${id}-label`}>
          {label}
        </span>
      )}
      {children}
      {hint && (
        <span class="hint" data-testid={`${id}-hint`}>
          {hint}
        </span>
      )}
    </label>
  );
}

export function EmptyState({
  icon,
  title,
  hint,
  action,
}: {
  icon?: ComponentChildren;
  title: string;
  hint?: string;
  action?: ComponentChildren;
}) {
  return (
    <div class="empty" data-testid={testId('empty-state', title)}>
      {icon}
      <div>
        <div style={{ fontWeight: 600, color: 'var(--text-muted)' }} data-testid={testId('empty-state-title', title)}>
          {title}
        </div>
        {hint && (
          <div class="hint" style={{ marginTop: 4 }} data-testid={testId('empty-state-hint', title)}>
            {hint}
          </div>
        )}
      </div>
      {action}
    </div>
  );
}

/** Matches --dur so the exit keyframes finish before the parent unmounts us. */
const MODAL_CLOSE_MS = 160;

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

export function Modal({
  title,
  onClose,
  children,
  footer,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: ComponentChildren;
  footer?: ComponentChildren;
  wide?: boolean;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const beginClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    setTimeout(() => onCloseRef.current(), MODAL_CLOSE_MS);
  }, []);

  useEffect(() => {
    const panel = panelRef.current;
    // Move focus into the dialog and keep Tab cycling within it.
    panel?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        beginClose();
        return;
      }
      if (e.key !== 'Tab' || !panel) return;
      const focusables = panel.querySelectorAll<HTMLElement>(FOCUSABLE);
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (!first || !last) return;
      if (e.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [beginClose]);

  return (
    <div class="overlay" data-closing={closing || undefined} onClick={beginClose} data-testid={testId('modal-overlay', title)}>
      <div
        class="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        ref={panelRef}
        style={wide ? { maxWidth: 760 } : undefined}
        onClick={(e) => e.stopPropagation()}
        data-testid={testId('modal', title)}
      >
        <div class="spread" style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)' }}>
          <h3 data-testid={testId('modal-title', title)}>{title}</h3>
          <button class="btn btn-ghost btn-icon" onClick={beginClose} aria-label="Close" data-testid={testId('modal-close', title)}>
            <IconX />
          </button>
        </div>
        <div style={{ padding: 20 }} data-testid={testId('modal-body', title)}>
          {children}
        </div>
        {footer && (
          <div
            class="row"
            style={{ justifyContent: 'flex-end', padding: '14px 20px', borderTop: '1px solid var(--border)', gap: 8 }}
            data-testid={testId('modal-footer', title)}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function Tabs<T extends string>({
  tabs,
  active,
  onChange,
  scroll,
  testId: id = 'tablist',
  panelId,
}: {
  tabs: ReadonlyArray<{ id: T; label: string; icon?: ComponentChildren; dot?: boolean }>;
  active: T;
  onChange: (id: T) => void;
  scroll?: boolean;
  testId?: string;
  /** When set, each tab controls the panel `${panelId}-${tab.id}` (render it with role="tabpanel"). */
  panelId?: string;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  // A scrollable bar can leave the selected tab off-screen at narrow widths.
  useEffect(() => {
    if (scroll)
      listRef.current
        ?.querySelector<HTMLElement>(`[data-testid="${id}-tab-${active}"]`)
        ?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [scroll, active, id]);
  // Roving focus: arrows both select and move focus, wrapping at either end.
  const move = (e: KeyboardEvent, dir: 1 | -1) => {
    e.preventDefault();
    const idx = tabs.findIndex((t) => t.id === active);
    const next = tabs[(idx + dir + tabs.length) % tabs.length];
    if (!next) return;
    onChange(next.id);
    listRef.current?.querySelector<HTMLButtonElement>(`[data-testid="${id}-tab-${next.id}"]`)?.focus();
  };
  return (
    <div
      ref={listRef}
      class={scroll ? 'tabs tabs-scroll' : 'tabs'}
      role="tablist"
      data-testid={id}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') move(e, 1);
        else if (e.key === 'ArrowLeft') move(e, -1);
      }}
    >
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={t.id === active}
          aria-controls={panelId ? `${panelId}-${t.id}` : undefined}
          tabIndex={t.id === active ? 0 : -1}
          class="tab"
          onClick={() => onChange(t.id)}
          data-testid={`${id}-tab-${t.id}`}
        >
          {t.icon && (
            <span class="tab-icon" data-testid={`${id}-tab-${t.id}-icon`}>
              {t.icon}
            </span>
          )}
          <span class="tab-label" data-testid={`${id}-tab-${t.id}-label`}>
            {t.label}
          </span>
          {t.dot && <span class="tab-dot" title="Has output" data-testid={`${id}-tab-${t.id}-dot`} />}
        </button>
      ))}
    </div>
  );
}

/**
 * Fit-score donut, size-parametric (92px Fit tab, 44px Overview). Mounts at
 * 0deg and fills on the next frame so the registered --ring-p sweeps in.
 */
export function ScoreRing({ score, color, size = 92, testId = 'score' }: { score: number; color: string; size?: number; testId?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const raf = requestAnimationFrame(() => ref.current?.style.setProperty('--ring-p', `${score * 3.6}deg`));
    return () => cancelAnimationFrame(raf);
  }, [score]);
  return (
    <div
      ref={ref}
      class="score-ring"
      role="img"
      aria-label={`Fit score ${score} of 100`}
      style={{ width: size, height: size, '--ring-color': color, '--ring-p': '0deg' }}
      data-testid={`${testId}-ring`}
    >
      <div class="score-ring-inner" data-testid={`${testId}-inner`}>
        <span style={{ fontSize: size < 56 ? 'var(--fs-sm)' : '1.5rem' }} data-testid={`${testId}-value`}>
          {score}
        </span>
      </div>
    </div>
  );
}

export function Meter({ value, max = 100, testId = 'meter' }: { value: number; max?: number; testId?: string }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div class="meter" role="progressbar" data-testid={testId} aria-valuemin={0} aria-valuenow={value} aria-valuemax={max}>
      <span style={{ width: `${pct}%` }} data-testid={`${testId}-fill`} />
    </div>
  );
}

type CalloutTone = 'accent' | 'success' | 'warning' | 'danger' | 'info';

/** Tinted attention card (replaces the hand-built accent cards in Popup/CompatibilityTab). */
export function Callout({
  tone = 'accent',
  icon,
  title,
  children,
  action,
}: {
  tone?: CalloutTone;
  icon?: ComponentChildren;
  title?: string;
  children: ComponentChildren;
  action?: ComponentChildren;
}) {
  const id = testId('callout', title ?? tone);
  return (
    <div class="card" style={{ borderColor: `var(--${tone})`, background: `var(--${tone}-soft)` }} data-testid={id}>
      {(icon || title) && (
        <div class="row" style={{ gap: 'var(--s-2)', marginBottom: 'var(--s-2)' }} data-testid={`${id}-title`}>
          {icon}
          {title && <strong>{title}</strong>}
        </div>
      )}
      <div style={{ fontSize: 'var(--fs-sm)' }} data-testid={`${id}-body`}>
        {children}
      </div>
      {action && (
        <div style={{ marginTop: 'var(--s-3)' }} data-testid={`${id}-action`}>
          {action}
        </div>
      )}
    </div>
  );
}

/** Accent-soft rounded icon square (the 34px tile duplicated across Popup). */
export function IconTile({ icon, size = 34 }: { icon: ComponentChildren; size?: number }) {
  return (
    <div
      style={{
        display: 'grid',
        placeItems: 'center',
        width: size,
        height: size,
        borderRadius: 10,
        background: 'var(--accent-soft)',
        color: 'var(--accent)',
        flex: 'none',
      }}
      data-testid="icon-tile"
    >
      {icon}
    </div>
  );
}

/** Content-shaped shimmer loader; `block` prepends a block (use lines={0} for block-only). */
export function Skeleton({ lines = 3, block }: { lines?: number; block?: boolean }) {
  return (
    <div class="col" style={{ gap: 'var(--s-2)' }} aria-hidden="true" data-testid="skeleton">
      {block && <div class="skeleton-block" data-testid="skeleton-block" />}
      {Array.from({ length: lines }, (_, i) => (
        // Shorter last line reads as a paragraph, not a wireframe.
        <div key={i} class="skeleton-line" style={i === lines - 1 ? { width: '60%' } : undefined} data-testid="skeleton-line" />
      ))}
    </div>
  );
}

/** Design-system replacement for native confirm(). */
export function ConfirmDialog({
  title,
  message,
  confirmLabel = 'Confirm',
  danger,
  onConfirm,
  onCancel,
}: {
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal
      title={title}
      onClose={onCancel}
      footer={
        <>
          <Button onClick={onCancel} data-testid="confirm-cancel">
            Cancel
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} data-testid="confirm-accept">
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p style={{ margin: 0 }} data-testid="confirm-message">
        {message}
      </p>
    </Modal>
  );
}

export interface MenuItem {
  label: string;
  icon?: ComponentChildren;
  onSelect?: () => void;
  /** Renders as a real link (external targets keep native middle-click/copy). */
  href?: string;
  danger?: boolean;
  /** Any item with `checked` defined renders as a menuitemradio (stage picker). */
  checked?: boolean;
  'data-testid'?: string;
}

/**
 * Accessible dropdown menu — the design-system answer to action rows that
 * outgrow narrow panels: secondary actions collapse behind one trigger instead
 * of overflowing. Arrow keys cycle, Escape/outside-click close, focus returns
 * to the trigger on close.
 */
export function Menu({
  label,
  icon,
  items,
  align = 'end',
  hideLabel,
  chevron = !hideLabel,
  triggerClass = hideLabel ? 'btn btn-ghost btn-icon' : 'btn btn-ghost btn-sm',
  'data-testid': dataTestId,
}: {
  label: string;
  icon?: ComponentChildren;
  items: ReadonlyArray<MenuItem | 'divider'>;
  /** Which trigger edge the popup hugs — pick the side with room at 320px. */
  align?: 'start' | 'end';
  /** Icon-only trigger; `label` becomes its aria-label. */
  hideLabel?: boolean;
  chevron?: boolean;
  triggerClass?: string;
  'data-testid'?: string;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    if (refocus) wrapRef.current?.querySelector<HTMLElement>('[aria-haspopup]')?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) close(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open, close]);

  const onKey = (e: KeyboardEvent) => {
    // APG menu-button: tabbing out closes the menu, focus moves on naturally.
    if (e.key === 'Tab') {
      setOpen(false);
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      close(true);
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const els = Array.from(wrapRef.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? []);
    if (!els.length) return;
    const idx = els.indexOf(document.activeElement as HTMLElement);
    const next = e.key === 'ArrowDown' ? (idx + 1) % els.length : (idx - 1 + els.length) % els.length;
    els[next]?.focus();
  };

  const id = dataTestId ?? testId('menu', label);
  return (
    <div ref={wrapRef} class="menu-wrap" onKeyDown={onKey} data-testid={id}>
      <button
        class={triggerClass}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={hideLabel ? label : undefined}
        title={hideLabel ? label : undefined}
        onClick={() => setOpen((o) => !o)}
        data-testid={`${id}-trigger`}
      >
        {icon}
        {!hideLabel && label}
        {chevron && <IconChevronDown size={13} />}
      </button>
      {open && (
        <div
          class="menu-pop"
          role="menu"
          aria-label={label}
          data-align={align}
          // Land focus on the checked item (radio menus) or the first item.
          ref={(el) => el?.querySelector<HTMLElement>('[aria-checked="true"], [role^="menuitem"]')?.focus()}
          data-testid={`${id}-pop`}
        >
          {items.map((item, i) =>
            item === 'divider' ? (
              <div key={i} class="menu-divider" role="separator" />
            ) : item.href ? (
              <a
                key={i}
                class="menu-item"
                role="menuitem"
                href={item.href}
                target="_blank"
                rel="noreferrer"
                onClick={() => close(false)}
                data-testid={item['data-testid'] ?? testId(`${id}-item`, item.label)}
              >
                {item.icon}
                {item.label}
              </a>
            ) : (
              <button
                key={i}
                class="menu-item"
                role={item.checked !== undefined ? 'menuitemradio' : 'menuitem'}
                aria-checked={item.checked}
                data-danger={item.danger || undefined}
                onClick={() => {
                  close(true);
                  item.onSelect?.();
                }}
                data-testid={item['data-testid'] ?? testId(`${id}-item`, item.label)}
              >
                {item.icon}
                {item.label}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

/** Tiny inline autosave indicator. Renders nothing while idle. */
export function SaveStatus({ state }: { state: 'idle' | 'saving' | 'saved' | 'dirty' }) {
  if (state === 'idle') return null;
  return (
    <span
      class="row hint"
      style={{ gap: 6, ...(state === 'saved' ? { color: 'var(--success)' } : {}) }}
      role="status"
      data-state={state}
      data-testid="save-status"
    >
      {state === 'saving' && <span class="spinner" style={{ width: 12, height: 12 }} />}
      {state === 'saved' && <IconCheck size={12} />}
      {state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved' : 'Unsaved changes'}
    </span>
  );
}

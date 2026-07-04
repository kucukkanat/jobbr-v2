import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render } from 'preact';
import { Badge, ConfirmDialog, Menu, Meter, Modal, SaveStatus, ScoreRing, Skeleton, Tabs } from './primitives';
import { ToastProvider, useToast } from './toast';

let host: HTMLDivElement;

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
});

afterEach(() => {
  render(null, host);
  host.remove();
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const $ = <T extends HTMLElement>(sel: string) => host.querySelector<T>(sel);

describe('Badge', () => {
  it('maps semantic tones to theme tokens + soft background', () => {
    render(<Badge tone="success">ok</Badge>, host);
    const el = $('[data-testid="badge"]');
    expect(el?.getAttribute('style')).toContain('var(--success)');
    expect(el?.getAttribute('style')).toContain('var(--success-soft)');
  });

  it('keeps legacy free-form colors as raw color/border', () => {
    render(<Badge tone="#ff0000">raw</Badge>, host);
    const style = $('[data-testid="badge"]')?.getAttribute('style') ?? '';
    expect(style).toContain('#ff0000');
    expect(style).not.toContain('-soft');
  });
});

describe('Meter', () => {
  it('exposes a full progressbar contract', () => {
    render(<Meter value={30} max={60} />, host);
    const el = $('[data-testid="meter"]');
    expect(el?.getAttribute('role')).toBe('progressbar');
    expect(el?.getAttribute('aria-valuemin')).toBe('0');
    expect(el?.getAttribute('aria-valuenow')).toBe('30');
    expect(el?.getAttribute('aria-valuemax')).toBe('60');
  });
});

describe('Modal', () => {
  it('is a focused dialog and animates close before calling onClose', async () => {
    let closed = false;
    render(
      <Modal title="Test" onClose={() => (closed = true)}>
        body
      </Modal>,
      host,
    );
    await sleep(40); // preact flushes effects on a rAF tick
    const panel = $('[data-testid="modal-test"]');
    expect(panel?.getAttribute('role')).toBe('dialog');
    expect(panel?.getAttribute('aria-modal')).toBe('true');
    expect(document.activeElement).toBe(panel);

    $('[data-testid="modal-close-test"]')?.click();
    await sleep(0);
    expect($('[data-testid="modal-overlay-test"]')?.hasAttribute('data-closing')).toBe(true);
    expect(closed).toBe(false); // exit animation still playing
    await sleep(200);
    expect(closed).toBe(true);
  });

  it('closes on Escape', async () => {
    let closed = false;
    render(
      <Modal title="Esc" onClose={() => (closed = true)}>
        body
      </Modal>,
      host,
    );
    await sleep(40);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await sleep(200);
    expect(closed).toBe(true);
  });
});

describe('Tabs', () => {
  const tabs = [
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B' },
    { id: 'c', label: 'C' },
  ] as const;

  it('associates panels and roves tabIndex', () => {
    render(<Tabs tabs={tabs} active="b" onChange={() => {}} testId="t" panelId="p" />, host);
    const activeTab = $('[data-testid="t-tab-b"]');
    expect(activeTab?.getAttribute('aria-controls')).toBe('p-b');
    expect(activeTab?.getAttribute('tabindex')).toBe('0');
    expect($('[data-testid="t-tab-a"]')?.getAttribute('tabindex')).toBe('-1');
  });

  it('wraps selection on arrow keys', () => {
    let selected = '';
    render(<Tabs tabs={tabs} active="a" onChange={(id) => (selected = id)} testId="t" />, host);
    const list = $('[data-testid="t"]');
    list?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(selected).toBe('c'); // wrapped backwards from the first tab
    list?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(selected).toBe('b');
  });
});

describe('Skeleton', () => {
  it('renders the requested lines, block-first when asked', () => {
    render(<Skeleton lines={2} block />, host);
    expect(host.querySelectorAll('[data-testid="skeleton-line"]')).toHaveLength(2);
    expect(host.querySelectorAll('[data-testid="skeleton-block"]')).toHaveLength(1);
  });
});

describe('ConfirmDialog', () => {
  it('wires confirm and cancel', async () => {
    let confirmed = false;
    let cancelled = false;
    render(
      <ConfirmDialog
        title="Delete?"
        message="Gone forever."
        danger
        onConfirm={() => (confirmed = true)}
        onCancel={() => (cancelled = true)}
      />,
      host,
    );
    expect($('[data-testid="confirm-message"]')?.textContent).toBe('Gone forever.');
    $('[data-testid="confirm-accept"]')?.click();
    expect(confirmed).toBe(true);
    $('[data-testid="confirm-cancel"]')?.click();
    expect(cancelled).toBe(true);
  });
});

describe('SaveStatus', () => {
  it('renders nothing while idle and labels the other states', () => {
    render(<SaveStatus state="idle" />, host);
    expect($('[data-testid="save-status"]')).toBeNull();
    render(<SaveStatus state="dirty" />, host);
    expect($('[data-testid="save-status"]')?.textContent).toContain('Unsaved changes');
    render(<SaveStatus state="saved" />, host);
    expect($('[data-testid="save-status"]')?.getAttribute('data-state')).toBe('saved');
  });
});

describe('toast', () => {
  function Fire() {
    const toast = useToast();
    return (
      <button data-testid="fire-error" onClick={() => toast.error('boom')}>
        fire
      </button>
    );
  }

  it('error toasts alert, persist, and animate out on dismiss', async () => {
    render(
      <ToastProvider>
        <Fire />
      </ToastProvider>,
      host,
    );
    $('[data-testid="fire-error"]')?.click();
    await sleep(0);
    const toast = $('[data-testid="toast-error"]');
    expect(toast?.getAttribute('role')).toBe('alert');

    $('[data-testid="toast-dismiss-error"]')?.click();
    await sleep(0);
    expect($('[data-testid="toast-error"]')?.hasAttribute('data-closing')).toBe(true);
    await sleep(200);
    expect($('[data-testid="toast-error"]')).toBeNull();
  });
});

describe('Menu', () => {
  const items = [
    { label: 'Open posting', href: 'https://example.com/job', 'data-testid': 'menu-open' },
    { label: 'Copy link', onSelect: () => undefined, 'data-testid': 'menu-copy' },
    'divider' as const,
    { label: 'Delete…', danger: true, onSelect: () => undefined, 'data-testid': 'menu-delete' },
  ];

  it('opens on click, renders roles, and closes on Escape with focus restored', async () => {
    render(<Menu label="More actions" items={items} data-testid="m" />, host);
    const trigger = $<HTMLButtonElement>('[data-testid="m-trigger"]');
    expect(trigger?.getAttribute('aria-haspopup')).toBe('menu');
    expect(trigger?.getAttribute('aria-expanded')).toBe('false');

    trigger?.click();
    await sleep(0);
    expect(trigger?.getAttribute('aria-expanded')).toBe('true');
    const pop = $('[data-testid="m-pop"]');
    expect(pop?.getAttribute('role')).toBe('menu');
    expect($('[data-testid="menu-open"]')?.getAttribute('role')).toBe('menuitem');
    expect($<HTMLAnchorElement>('[data-testid="menu-open"]')?.href).toBe('https://example.com/job');
    expect($('[data-testid="menu-delete"]')?.hasAttribute('data-danger')).toBe(true);

    pop?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await sleep(0);
    expect($('[data-testid="m-pop"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('cycles focus with arrow keys, wrapping past the ends', async () => {
    render(<Menu label="More actions" items={items} data-testid="m" />, host);
    $<HTMLButtonElement>('[data-testid="m-trigger"]')?.click();
    await sleep(0);
    // Focus lands on the first item when nothing is checked.
    expect(document.activeElement).toBe($('[data-testid="menu-open"]'));

    const pop = $('[data-testid="m-pop"]');
    pop?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe($('[data-testid="menu-copy"]'));
    pop?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    pop?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    // Wrapped past the first item to the last.
    expect(document.activeElement).toBe($('[data-testid="menu-delete"]'));
  });

  it('runs onSelect and closes when an item is clicked', async () => {
    let selected = false;
    render(
      <Menu
        label="More actions"
        items={[{ label: 'Do it', onSelect: () => (selected = true), 'data-testid': 'menu-do' }]}
        data-testid="m"
      />,
      host,
    );
    $<HTMLButtonElement>('[data-testid="m-trigger"]')?.click();
    await sleep(0);
    $<HTMLButtonElement>('[data-testid="menu-do"]')?.click();
    expect(selected).toBe(true);
    await sleep(0);
    expect($('[data-testid="m-pop"]')).toBeNull();
  });

  it('renders radio semantics and focuses the checked item on open', async () => {
    render(
      <Menu
        label="Stage"
        items={[
          { label: 'Saved', checked: false, onSelect: () => undefined, 'data-testid': 'stage-saved' },
          { label: 'Applied', checked: true, onSelect: () => undefined, 'data-testid': 'stage-applied' },
        ]}
        data-testid="m"
      />,
      host,
    );
    $<HTMLButtonElement>('[data-testid="m-trigger"]')?.click();
    await sleep(0);
    expect($('[data-testid="stage-applied"]')?.getAttribute('role')).toBe('menuitemradio');
    expect($('[data-testid="stage-applied"]')?.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe($('[data-testid="stage-applied"]'));
  });
});

describe('ScoreRing', () => {
  it('exposes the score to AT and sweeps the ring in after mount', async () => {
    render(<ScoreRing score={72} color="var(--warning)" size={44} testId="fit" />, host);
    const ring = $('[data-testid="fit-ring"]');
    expect(ring?.getAttribute('role')).toBe('img');
    expect(ring?.getAttribute('aria-label')).toBe('Fit score 72 of 100');
    expect($('[data-testid="fit-value"]')?.textContent).toBe('72');
    // Mounts at 0deg, then the effect sets the real angle so --ring-p transitions.
    await sleep(30);
    expect(ring?.getAttribute('style')).toContain('259.2deg');
  });
});

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render } from 'preact';
import { ToastProvider } from '@/ui/components/toast';
import { CopilotDB, __setDb } from '@/lib/storage/db';
import { applicationRepo, compatibilityRepo } from '@/lib/storage/repos';
import { configStore } from '@/lib/storage/store';
import { newApplication } from '@/lib/domain/factories';
import { TrackerView, dueToneFor, fitTone, sortOverdueFirst } from './TrackerView';

// Mounts the real Tracker against happy-dom + fake-indexeddb and asserts logos,
// added dates, follow-up nudges, fit chips, and keyboard activation across the
// board and list layouts.

const DAY = 86_400_000;

let counter = 0;
let host: HTMLDivElement;

beforeEach(async () => {
  __setDb(new CopilotDB(`tracker-view-${counter++}`));
  // The chrome.storage shim persists for the whole file, so a test that
  // switched to the list layout would otherwise leak into later board tests.
  await configStore.setUi({ ...(await configStore.getUi()), trackerView: 'board' });
  host = document.createElement('div');
  document.body.appendChild(host);
});

afterEach(() => {
  render(null, host);
  host.remove();
  __setDb(null);
});

const tick = () => new Promise((r) => setTimeout(r, 0));

async function waitFor(predicate: () => boolean, tries = 60): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    if (predicate()) return true;
    await tick();
  }
  return predicate();
}

function q<T extends Element = HTMLElement>(selector: string): T {
  const el = host.querySelector<T>(selector);
  if (!el) throw new Error(`expected element ${selector}`);
  return el;
}

// Preact only maps onDragStart→native 'dragstart' when the node exposes an
// `ondragstart` IDL prop. Real browsers do; happy-dom does not, so there Preact
// registers the raw camelCase name ('DragStart'/'Drop'). Firing both spellings
// keeps this test honest under either environment (only the registered one has a
// listener). Note the alias must be the exact camelCase — 'DragStart', not 'Dragstart'.
const PREACT_DND_NAME = { dragstart: 'DragStart', drop: 'Drop' } as const;
const fireDnd = (el: Element, type: keyof typeof PREACT_DND_NAME) => {
  el.dispatchEvent(new Event(type, { bubbles: true }));
  el.dispatchEvent(new Event(PREACT_DND_NAME[type], { bubbles: true }));
};

const mount = (onOpen: (id: number) => void = () => {}) =>
  render(
    <ToastProvider>
      <TrackerView onOpen={onOpen} />
    </ToastProvider>,
    host,
  );

const report = (applicationId: number, overallScore: number) => ({
  applicationId,
  overallScore,
  dimensions: [],
  matchedStrengths: [],
  gaps: [],
  recommendations: [],
  assumptions: [],
  model: 'test',
  createdAt: new Date().toISOString(),
});

describe('due/fit helpers', () => {
  const now = Date.UTC(2026, 6, 1, 12);

  it('classifies nextActionAt as overdue, due-soon, or upcoming', () => {
    expect(dueToneFor(new Date(now - 1).toISOString(), now)).toBe('overdue');
    expect(dueToneFor(new Date(now + 60_000).toISOString(), now)).toBe('due-soon');
    expect(dueToneFor(new Date(now + DAY + 1).toISOString(), now)).toBe('upcoming');
  });

  it('maps fit scores to semantic tones', () => {
    expect(fitTone(75)).toBe('success');
    expect(fitTone(74)).toBe('warning');
    expect(fitTone(50)).toBe('warning');
    expect(fitTone(49)).toBe('danger');
  });

  it('sorts overdue apps first while keeping relative order otherwise', () => {
    const mk = (role: string, at: string | null) => newApplication({ role, nextActionAt: at });
    const soon = mk('soon', new Date(now + 3_600_000).toISOString());
    const none = mk('none', null);
    const late = mk('late', new Date(now - DAY).toISOString());
    expect(sortOverdueFirst([soon, none, late], now).map((a) => a.role)).toEqual(['late', 'soon', 'none']);
  });
});

describe('TrackerView logo + added date', () => {
  it('shows a favicon and the added date on board cards', async () => {
    const id = await applicationRepo.create(
      newApplication({ company: 'Acme', role: 'Platform Engineer', sourceUrl: 'https://www.acme.com/jobs/42', stage: 'saved' }),
    );
    mount();

    expect(await waitFor(() => host.querySelector(`[data-testid="tracker-app-card-${id}"]`) != null)).toBe(true);
    const logo = host.querySelector<HTMLImageElement>(`[data-testid="tracker-app-card-${id}"] [data-testid="company-logo-img"]`);
    expect(logo?.getAttribute('src')).toBe('https://icons.duckduckgo.com/ip3/acme.com.ico');
    expect(host.querySelector(`[data-testid="tracker-app-card-${id}-added"]`)?.textContent).toContain('Added');
  });

  it('falls back to a monogram when a job has no posting URL', async () => {
    const id = await applicationRepo.create(newApplication({ company: 'Globex', role: 'SRE', sourceUrl: '', stage: 'saved' }));
    mount();

    expect(await waitFor(() => host.querySelector(`[data-testid="tracker-app-card-${id}"]`) != null)).toBe(true);
    const card = host.querySelector(`[data-testid="tracker-app-card-${id}"]`);
    expect(card?.querySelector('[data-testid="company-logo-img"]')).toBeNull();
    expect(card?.querySelector('[data-testid="company-logo-monogram"]')?.textContent).toBe('G');
  });

  it('renders a logo and a merged Dates column in the list view', async () => {
    const id = await applicationRepo.create(
      newApplication({ company: 'Initech', role: 'Backend', sourceUrl: 'https://initech.com/careers', stage: 'saved' }),
    );
    // Persist the list layout up front; the view restores it on mount, which
    // avoids racing a toggle click against that async restore.
    await configStore.setUi({ ...(await configStore.getUi()), trackerView: 'list' });
    mount();

    expect(await waitFor(() => host.querySelector('[data-testid="tracker-list"]') != null)).toBe(true);
    expect(Array.from(host.querySelectorAll('th')).some((th) => th.textContent === 'Dates')).toBe(true);
    const row = host.querySelector(`[data-testid="tracker-list-row-${id}"]`);
    expect(row?.querySelector('[data-testid="company-logo-img"]')).not.toBeNull();
    // Role and company share one cell; both dates share another.
    expect(host.querySelector(`[data-testid="tracker-list-row-${id}-role-cell"]`)?.textContent).toContain('Initech');
    expect(host.querySelector(`[data-testid="tracker-list-row-${id}-added"]`)?.textContent).toContain('Added');
    expect(host.querySelector(`[data-testid="tracker-list-row-${id}-updated"]`)?.textContent).toContain('Updated');
  });
});

describe('TrackerView next-action nudges', () => {
  it('tones due chips, sorts overdue cards first, and counts follow-ups in the header', async () => {
    const now = Date.now();
    // Distinct updatedAt values pin the repo order (newest first): soon, none, late.
    const soonId = await applicationRepo.create(
      newApplication({ role: 'Soon', nextActionAt: new Date(now + 3_600_000).toISOString(), updatedAt: new Date(now).toISOString() }),
    );
    const noneId = await applicationRepo.create(newApplication({ role: 'None', updatedAt: new Date(now - 1_000).toISOString() }));
    const lateId = await applicationRepo.create(
      newApplication({ role: 'Late', nextActionAt: new Date(now - DAY).toISOString(), updatedAt: new Date(now - 2_000).toISOString() }),
    );
    mount();

    expect(await waitFor(() => host.querySelector(`[data-testid="tracker-app-card-${lateId}"]`) != null)).toBe(true);
    expect(q(`[data-testid="tracker-app-card-${lateId}-due"]`).getAttribute('data-due')).toBe('overdue');
    expect(q(`[data-testid="tracker-app-card-${soonId}-due"]`).getAttribute('data-due')).toBe('due-soon');
    expect(host.querySelector(`[data-testid="tracker-app-card-${noneId}-due"]`)).toBeNull();

    const order = Array.from(host.querySelectorAll('[data-testid="tracker-board-column-saved-cards"] > *')).map((el) =>
      el.getAttribute('data-testid'),
    );
    expect(order).toEqual([`tracker-app-card-${lateId}`, `tracker-app-card-${soonId}`, `tracker-app-card-${noneId}`]);

    expect(q('[data-testid="tracker-followups-due"]').textContent).toContain('2 follow-ups due');
  });

  it('omits the follow-ups line when nothing is due within a day', async () => {
    await applicationRepo.create(newApplication({ role: 'Later', nextActionAt: new Date(Date.now() + 3 * DAY).toISOString() }));
    mount();

    expect(await waitFor(() => host.querySelector('[data-testid="tracker-board"]') != null)).toBe(true);
    expect(host.querySelector('[data-testid="tracker-followups-due"]')).toBeNull();
  });
});

describe('TrackerView fit chips', () => {
  it('shows the compatibility score on board cards', async () => {
    const id = await applicationRepo.create(newApplication({ company: 'Acme', role: 'Eng', stage: 'applied' }));
    await compatibilityRepo.upsert(report(id, 72));
    mount();

    expect(await waitFor(() => host.querySelector(`[data-testid="tracker-app-card-${id}-fit"]`) != null)).toBe(true);
    expect(q(`[data-testid="tracker-app-card-${id}-fit"]`).textContent).toBe('72');
  });

  it('shows the Fit column in the list view and has no Due column', async () => {
    const scored = await applicationRepo.create(newApplication({ role: 'Scored', nextActionAt: new Date(Date.now() - DAY).toISOString() }));
    const blank = await applicationRepo.create(newApplication({ role: 'Blank', updatedAt: new Date(Date.now() - 1_000).toISOString() }));
    await compatibilityRepo.upsert(report(scored, 81));
    await configStore.setUi({ ...(await configStore.getUi()), trackerView: 'list' });
    mount();

    expect(await waitFor(() => host.querySelector(`[data-testid="tracker-list-row-${scored}-fit"]`) != null)).toBe(true);
    const heads = Array.from(host.querySelectorAll('th')).map((th) => th.textContent);
    expect(heads).toContain('Fit');
    expect(heads).not.toContain('Due');
    expect(q(`[data-testid="tracker-list-row-${scored}-fit"]`).textContent).toBe('81');
    expect(q(`[data-testid="tracker-list-row-${blank}-fit-cell"]`).textContent).toBe('—');
    expect(host.querySelector(`[data-testid="tracker-list-row-${scored}-due-cell"]`)).toBeNull();
  });
});

describe('TrackerView keyboard + quick stage change', () => {
  it('opens a board card with Enter but ignores keys from nested controls', async () => {
    const id = await applicationRepo.create(newApplication({ role: 'Eng', stage: 'saved' }));
    let opened: number | null = null;
    mount((appId) => {
      opened = appId;
    });

    expect(await waitFor(() => host.querySelector(`[data-testid="tracker-app-card-${id}"]`) != null)).toBe(true);
    const card = q(`[data-testid="tracker-app-card-${id}"]`);
    expect(card.getAttribute('role')).toBe('button');
    expect(card.getAttribute('tabindex')).toBe('0');

    q(`[data-testid="tracker-app-card-${id}-stage-select"]`).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(opened).toBeNull();

    card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(opened).toBe(id);
  });

  it('moves a card to any stage via its inline select', async () => {
    const id = await applicationRepo.create(newApplication({ role: 'Eng', stage: 'saved' }));
    mount();

    expect(await waitFor(() => host.querySelector(`[data-testid="tracker-app-card-${id}"]`) != null)).toBe(true);

    const select = q<HTMLSelectElement>(`[data-testid="tracker-app-card-${id}-stage-select"]`);
    select.value = 'offer';
    select.dispatchEvent(new Event('change', { bubbles: true }));

    expect(
      await waitFor(
        () => host.querySelector(`[data-testid="tracker-board-column-offer-cards"] [data-testid="tracker-app-card-${id}"]`) != null,
      ),
    ).toBe(true);
  });

  it('moves a card to a new stage by dragging it onto that column and drops the move arrows', async () => {
    const id = await applicationRepo.create(newApplication({ role: 'Eng', stage: 'saved' }));
    mount();

    expect(await waitFor(() => host.querySelector(`[data-testid="tracker-app-card-${id}"]`) != null)).toBe(true);
    const card = q(`[data-testid="tracker-app-card-${id}"]`);
    expect(card.getAttribute('draggable')).toBe('true');
    // Dragging replaces the old ← → controls entirely.
    expect(host.querySelector(`[data-testid="tracker-app-card-${id}-move-back"]`)).toBeNull();
    expect(host.querySelector(`[data-testid="tracker-app-card-${id}-move-forward"]`)).toBeNull();

    // dragstart records the source id, drop on the target column commits the stage change.
    // A real drag spans multiple event-loop turns; the tick lets the pick-up re-render
    // settle (dimmed card, expanded drop zones) before the drop lands, as it would live.
    fireDnd(card, 'dragstart');
    await tick();
    fireDnd(q('[data-testid="tracker-board-column-interview"]'), 'drop');

    expect(
      await waitFor(
        () => host.querySelector(`[data-testid="tracker-board-column-interview-cards"] [data-testid="tracker-app-card-${id}"]`) != null,
      ),
    ).toBe(true);
  });

  it('opens a list row with Space and marks it focusable', async () => {
    const id = await applicationRepo.create(newApplication({ role: 'Eng' }));
    await configStore.setUi({ ...(await configStore.getUi()), trackerView: 'list' });
    let opened: number | null = null;
    mount((appId) => {
      opened = appId;
    });

    expect(await waitFor(() => host.querySelector(`[data-testid="tracker-list-row-${id}"]`) != null)).toBe(true);
    const row = q(`[data-testid="tracker-list-row-${id}"]`);
    expect(row.getAttribute('tabindex')).toBe('0');
    expect(row.classList.contains('row-hover')).toBe(true);
    row.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    expect(opened).toBe(id);
  });
});

describe('TrackerView loading + board layout', () => {
  it('shows a skeleton before the first query resolves, then the empty state', async () => {
    mount();

    // render() is synchronous while the liveQuery resolves async, so the very
    // first paint must show the loading skeleton, not the empty state.
    expect(host.querySelector('[data-testid="tracker-loading"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="tracker-empty-add-application"]')).toBeNull();

    expect(await waitFor(() => host.querySelector('[data-testid="tracker-empty-add-application"]') != null)).toBe(true);
    expect(host.querySelector('[data-testid="tracker-loading"]')).toBeNull();
  });

  it('collapses empty board columns to a header-only strip', async () => {
    await applicationRepo.create(newApplication({ role: 'Eng', stage: 'saved' }));
    mount();

    expect(await waitFor(() => host.querySelector('[data-testid="tracker-board"]') != null)).toBe(true);
    expect(q('[data-testid="tracker-board-column-saved"]').getAttribute('style') ?? '').toContain('min-height');
    expect(q('[data-testid="tracker-board-column-offer"]').getAttribute('style') ?? '').not.toContain('min-height');
    const grid = q('[data-testid="tracker-board"]').getAttribute('style') ?? '';
    expect(grid).toContain('minmax(220px, 1fr)');
  });
});

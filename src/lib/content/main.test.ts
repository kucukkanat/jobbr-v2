import { describe, it, expect, afterEach } from 'vitest';
import { makeUrlChangeHandler, renderPill } from './main';
import type { PillState } from './protocol';

const baseState = (tracked: PillState['trackedJob'], compatibilityScore: number | null): PillState => ({
  enabled: true,
  sources: [{ id: 'resume:1', name: 'My résumé' }],
  trackedJob: tracked,
  compatibilityScore,
});

function render(state: PillState): ShadowRoot {
  const host = document.createElement('div');
  host.id = 'jobbr-floating-pill';
  document.body.append(host);
  const root = host.attachShadow({ mode: 'open' });
  renderPill(root, state, { status: 'Ready', busy: false });
  return root;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('floating page pill', () => {
  it('detects SPA URL changes without firing for repeated checks of the same job', () => {
    let url = 'https://www.linkedin.com/jobs/collections/recommended/?currentJobId=4433219792';
    let refreshes = 0;
    const check = makeUrlChangeHandler(
      () => url,
      () => {
        refreshes += 1;
      },
    );

    expect(check()).toBe(false);
    url = 'https://www.linkedin.com/jobs/collections/recommended/?currentJobId=4427013811';
    expect(check()).toBe(true);
    expect(check()).toBe(false);
    expect(refreshes).toBe(1);
  });

  it('renders a dedicated drag handle and hides scoring until the page is tracked', () => {
    const root = render(baseState(null, null));

    const handle = root.querySelector<HTMLButtonElement>('[data-role="drag"]');
    expect(handle?.tagName).toBe('BUTTON');
    expect(handle?.getAttribute('aria-label')).toBe('Drag Jobbr pill');
    expect(root.querySelector('[data-role="score"]')).toBeNull();
    expect(root.querySelector('[data-tracked="false"]')).toBeTruthy();
    // Untracked pages offer the sole "Add job" action.
    expect(root.querySelector<HTMLButtonElement>('[data-role="add"]')?.textContent).toBe('Add job');
  });

  it('offers a close button that stays enabled while the pill is busy', () => {
    const host = document.createElement('div');
    host.id = 'jobbr-floating-pill';
    document.body.append(host);
    const root = host.attachShadow({ mode: 'open' });
    renderPill(root, baseState(null, null), { status: 'Filling form…', busy: true });

    const close = root.querySelector<HTMLButtonElement>('[data-role="close"]');
    expect(close?.tagName).toBe('BUTTON');
    expect(close?.getAttribute('aria-label')).toBe('Turn off Jobbr overlay');
    // Dismiss must remain actionable even mid-task, unlike the busy-disabled actions.
    expect(close?.disabled).toBe(false);
    expect(root.querySelector<HTMLButtonElement>('[data-role="add"]')?.disabled).toBe(true);
  });

  it('renders tracked scoring as a fixed donut-first recalculate action', () => {
    const root = render(
      baseState(
        {
          appId: 1,
          company: 'Acme',
          role: 'Platform Engineer',
          sourceUrl: 'https://example.com/jobs/1',
        },
        84,
      ),
    );

    const score = root.querySelector<HTMLButtonElement>('[data-role="score"]');
    const scoreChildren = Array.from(score?.children ?? []);
    const style = root.querySelector('style')?.textContent ?? '';

    expect(score?.textContent?.trim()).toBe('Recalculate');
    expect(scoreChildren[0]?.classList.contains('score-donut')).toBe(true);
    expect(scoreChildren[1]?.textContent).toBe('Recalculate');
    expect(score?.getAttribute('aria-label')).toContain('84/100');
    expect(root.querySelector('[data-tracked="true"]')).toBeTruthy();
    // Once tracked we're already on the job page, so no add/open button is shown.
    expect(root.querySelector('[data-role="add"]')).toBeNull();
    // The pill hugs its controls; the viewport cap is only a safety ceiling.
    expect(style).toContain('width: fit-content');
    expect(style).toContain('max-width: min(92vw, 720px)');
    expect(style).toContain('grid-template-columns: minmax(0, 1fr) 142px');
    expect(style).toContain('.score { width: 142px; }');
  });

  it('collapses the résumé picker into the Autofill button as a dropdown', () => {
    const root = render(baseState(null, null));

    // No standalone dropdown shown alongside the button — the button *is* the dropdown.
    expect(root.querySelector('select')).toBeNull();

    const details = root.querySelector<HTMLDetailsElement>('[data-role="autofill-menu"]');
    const summary = root.querySelector<HTMLElement>('[data-role="autofill"]');
    expect(details?.tagName).toBe('DETAILS');
    expect(details?.open).toBe(false); // closed until the button is clicked
    expect(summary?.tagName).toBe('SUMMARY');
    expect(summary?.textContent?.trim()).toBe('Autofill');

    const options = root.querySelectorAll<HTMLButtonElement>('[data-role="resume-option"]');
    expect(options.length).toBe(1);
    expect(options[0]?.textContent).toBe('My résumé');
    expect(options[0]?.dataset.sourceId).toBe('resume:1');
  });

  it('offers a hint instead of options when no résumé exists', () => {
    const root = render({ ...baseState(null, null), sources: [] });

    expect(root.querySelectorAll('[data-role="resume-option"]').length).toBe(0);
    expect(root.querySelector('.menu-empty')?.textContent).toContain('Create a résumé');
  });

  it('locks the résumé picker while a fill is in flight', () => {
    const host = document.createElement('div');
    host.id = 'jobbr-floating-pill';
    document.body.append(host);
    const root = host.attachShadow({ mode: 'open' });
    renderPill(root, baseState(null, null), { status: 'Filling form…', busy: true });

    expect(root.querySelector('[data-role="autofill-menu"]')?.classList.contains('is-busy')).toBe(true);
  });
});

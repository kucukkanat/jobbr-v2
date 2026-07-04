import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render } from 'preact';
import { SidePanel } from './SidePanel';
import { SIDEPANEL_ROUTE_KEY } from '@/lib/navigation/routes';
import { CopilotDB, __setDb } from '@/lib/storage/db';
import { applicationRepo } from '@/lib/storage/repos';
import { configStore } from '@/lib/storage/store';
import { newApplication } from '@/lib/domain/factories';

// Mounts the real side panel against the happy-dom + chrome shim (test/setup.unit.ts)
// and fake-indexeddb. Verifies navigation, the smart default landing, the setup
// checklist, deep-link fallbacks, and responsive markup.

let counter = 0;
let host: HTMLDivElement;

beforeEach(async () => {
  await chrome.storage.local.clear();
  __setDb(new CopilotDB(`sidepanel-${counter++}`));
  host = document.createElement('div');
  document.body.appendChild(host);
});

afterEach(() => {
  render(null, host);
  host.remove();
  __setDb(null);
});

const tick = () => new Promise((r) => setTimeout(r, 0));
const byLabel = (label: string) => Array.from(host.querySelectorAll<HTMLButtonElement>(`[aria-label="${label}"]`))[0];

async function waitFor(predicate: () => boolean | Promise<boolean>, tries = 50): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    if (await predicate()) return true;
    await tick();
  }
  return predicate();
}

describe('SidePanel', () => {
  it('renders the right rail with Résumés first (Profile removed)', async () => {
    render(<SidePanel />, host);
    await tick();
    const root = host.querySelector<HTMLElement>('[data-testid="sidepanel"]');
    const rail = host.querySelector<HTMLElement>('[data-testid="sidepanel-rail"]');
    const buttons = Array.from(host.querySelectorAll<HTMLButtonElement>('[data-testid^="rail-button-"]')).filter((b) =>
      b.matches('button'),
    );

    expect(root?.style.gridTemplateColumns).toBe('1fr 64px');
    expect(rail?.style.borderLeftStyle).toBe('solid');
    expect(rail?.style.borderLeftColor).toBe('var(--border)');
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['Résumés', 'Tracker', 'Overlay', 'Settings']);
    expect(byLabel('Profile')).toBeFalsy();
    expect(byLabel('Résumés')).toBeTruthy();
    expect(byLabel('Tracker')).toBeTruthy();
    expect(byLabel('Settings')).toBeTruthy();
  });

  it('exposes the overlay control as an on/off toggle, not a view selection', async () => {
    render(<SidePanel />, host);
    await waitFor(() => byLabel('Overlay')?.getAttribute('aria-pressed') === 'true');
    byLabel('Overlay')?.click();
    await waitFor(async () => {
      const res = await chrome.storage.local.get('cfg.ui');
      const ui = res['cfg.ui'] as { floatingPillEnabled?: boolean } | undefined;
      return ui?.floatingPillEnabled === false;
    });
    const res = await chrome.storage.local.get('cfg.ui');
    expect((res['cfg.ui'] as { floatingPillEnabled?: boolean } | undefined)?.floatingPillEnabled).toBe(false);
    expect(byLabel('Overlay')?.getAttribute('aria-pressed')).toBe('false');
  });

  it('opens settings inside the panel (no separate tab) and shows a section', async () => {
    render(<SidePanel />, host);
    await tick();
    byLabel('Settings')?.click();
    const ready = await waitFor(() => host.querySelector('.seg') != null);
    // The in-panel settings header + the segmented section nav should be present.
    expect(ready).toBe(true);
    expect(host.textContent).toContain('Settings');
    // Provider section content renders.
    expect(host.textContent).toContain('Provider');
  });

  it('navigates to the résumés view when a résumés route is queued (e.g. from settings)', async () => {
    render(<SidePanel />, host);
    await tick();
    byLabel('Tracker')?.click();
    await waitFor(() => host.querySelector('[data-testid="resumes-view"]') == null);
    // Simulate ProviderSection's "add your résumé" CTA queuing the route.
    await chrome.storage.local.set({ [SIDEPANEL_ROUTE_KEY]: { route: 'resumes', ts: Date.now() } });
    const routed = await waitFor(() => host.querySelector('[data-testid="resumes-view"]') != null);
    expect(routed).toBe(true);
  });

  it('treats the legacy profile route as résumés', async () => {
    render(<SidePanel />, host);
    await tick();
    byLabel('Tracker')?.click();
    await waitFor(() => host.querySelector('[data-testid="resumes-view"]') == null);
    await chrome.storage.local.set({ [SIDEPANEL_ROUTE_KEY]: { route: 'profile', ts: Date.now() } });
    const routed = await waitFor(() => host.querySelector('[data-testid="resumes-view"]') != null);
    expect(routed).toBe(true);
  });

  it('lands on the tracker by default once applications exist', async () => {
    await applicationRepo.create(newApplication({ company: 'Acme', role: 'Engineer', sourceUrl: '', location: '', stage: 'saved' }));
    render(<SidePanel />, host);
    const landed = await waitFor(() => host.querySelector('[data-testid="tracker-view"]') != null);
    expect(landed).toBe(true);
  });

  it('restores the last-used view on open', async () => {
    await configStore.setUi({ ...(await configStore.getUi()), lastView: 'resumes' });
    render(<SidePanel />, host);
    const landed = await waitFor(() => host.querySelector('[data-testid="resumes-view"]') != null);
    expect(landed).toBe(true);
  });

  it('shows the setup checklist until dismissed', async () => {
    render(<SidePanel />, host);
    const shown = await waitFor(() => host.querySelector('[data-testid="sidepanel-checklist"]') != null);
    expect(shown).toBe(true);
    // All three steps render, none complete on a fresh install.
    for (const step of ['key', 'resume', 'job']) {
      expect(host.querySelector(`[data-testid="sidepanel-checklist-${step}"]`)?.getAttribute('data-done')).toBe('false');
    }
    host.querySelector<HTMLButtonElement>('[data-testid="sidepanel-checklist-dismiss"]')?.click();
    const gone = await waitFor(() => host.querySelector('[data-testid="sidepanel-checklist"]') == null);
    expect(gone).toBe(true);
    const flag = await chrome.storage.local.get('onboarding.checklistDismissed');
    expect(flag['onboarding.checklistDismissed']).toBe(true);
  });

  it('falls back to the tracker with a banner when a tailor deep link has no applications', async () => {
    render(<SidePanel />, host);
    await tick();
    await chrome.storage.local.set({ [SIDEPANEL_ROUTE_KEY]: { route: 'tailor', ts: Date.now() } });
    const banner = await waitFor(() => host.querySelector('[data-testid="sidepanel-route-banner"]') != null);
    expect(banner).toBe(true);
    expect(host.querySelector('[data-testid="tracker-view"]')).toBeTruthy();
    // Any manual navigation clears the banner.
    byLabel('Résumés')?.click();
    const cleared = await waitFor(() => host.querySelector('[data-testid="sidepanel-route-banner"]') == null);
    expect(cleared).toBe(true);
  });

  it('uses responsive grid utilities (collapse-friendly) in forms', async () => {
    render(<SidePanel />, host);
    await tick();
    byLabel('Résumés')?.click();
    // Open a fresh résumé editor — its EEO section uses the responsive grid.
    const create = await waitFor(() => host.querySelector<HTMLButtonElement>('[data-testid="resumes-create-blank"]') != null);
    expect(create).toBe(true);
    host.querySelector<HTMLButtonElement>('[data-testid="resumes-create-blank"]')?.click();
    const found = await waitFor(() => host.querySelector('.grid-2') != null);
    expect(found).toBe(true);
  });
});

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render } from 'preact';
import { ToastProvider } from '@/ui/components/toast';
import { CopilotDB, __setDb } from '@/lib/storage/db';
import { applicationRepo, resumeRepo, compatibilityRepo, jdRepo } from '@/lib/storage/repos';
import { emptyResumeDocument, newApplication, nowIso } from '@/lib/domain/factories';
import type { ResumeDocument } from '@/lib/domain/types';
import { ApplicationView } from './ApplicationView';

let counter = 0;
let host: HTMLDivElement;

beforeEach(() => {
  __setDb(new CopilotDB(`application-view-${counter++}`));
  host = document.createElement('div');
  document.body.appendChild(host);
});

afterEach(() => {
  render(null, host);
  host.remove();
  __setDb(null);
});

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

async function waitFor(predicate: () => boolean | Promise<boolean>, tries = 60): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    if (await predicate()) return true;
    await tick();
  }
  return predicate();
}

async function waitForInput(testId: string): Promise<HTMLInputElement> {
  const found = await waitFor(() => host.querySelector<HTMLInputElement>(`[data-testid="${testId}"]`) != null);
  const input = host.querySelector<HTMLInputElement>(`[data-testid="${testId}"]`);
  if (!found || !input) throw new Error(`Missing input: ${testId}`);
  return input;
}

async function waitForEditable(testId: string): Promise<HTMLElement> {
  const found = await waitFor(() => host.querySelector<HTMLElement>(`[data-testid="${testId}"]`)?.contentEditable === 'plaintext-only');
  const el = host.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
  if (!found || !el) throw new Error(`Missing editable: ${testId}`);
  return el;
}

function inputText(input: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function editText(el: HTMLElement, value: string): void {
  el.textContent = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('ApplicationView', () => {
  it('persists an editable per-application résumé name', async () => {
    const appId = await applicationRepo.create(newApplication({ company: 'Acme', role: 'Platform Engineer' }));
    render(
      <ToastProvider>
        <ApplicationView appId={appId} initialTab="resume" onBack={() => undefined} onNavigateResumes={() => undefined} />
      </ToastProvider>,
      host,
    );

    const name = await waitForInput('application-resume-name');
    expect(name.value).toBe('Acme · Platform Engineer résumé');
    inputText(name, 'Acme staff backend CV');
    await tick();
    // Unmounting flushes the debounced autosave — the only save path now.
    render(null, host);

    expect(
      await waitFor(async () => {
        const app = await applicationRepo.get(appId);
        if (app?.resumeOverlayId == null) return false;
        return (await resumeRepo.getOverlay(app.resumeOverlayId))?.name === 'Acme staff backend CV';
      }),
    ).toBe(true);
  });

  it('saves the tailored résumé to the Résumés collection as a new master', async () => {
    const appId = await applicationRepo.create(newApplication({ company: 'Acme', role: 'Platform Engineer' }));
    render(
      <ToastProvider>
        <ApplicationView appId={appId} initialTab="resume" onBack={() => undefined} onNavigateResumes={() => undefined} />
      </ToastProvider>,
      host,
    );

    const name = await waitForInput('application-resume-name');
    inputText(name, 'Acme platform CV');
    await tick();

    expect(await resumeRepo.listMasters()).toHaveLength(0);
    // "Save to Résumés" lives in the Export menu now.
    host.querySelector<HTMLButtonElement>('[data-testid="application-resume-export-trigger"]')?.click();
    await tick();
    host.querySelector<HTMLButtonElement>('[data-testid="application-resume-save-to-masters"]')?.click();

    expect(await waitFor(async () => (await resumeRepo.listMasters()).some((m) => m.name === 'Acme platform CV'))).toBe(true);
  });

  it('links to the original job ad from the overview', async () => {
    const sourceUrl = 'https://example.com/jobs/platform-engineer';
    const appId = await applicationRepo.create(newApplication({ company: 'Acme', role: 'Platform Engineer', sourceUrl }));
    render(
      <ToastProvider>
        <ApplicationView appId={appId} onBack={() => undefined} onNavigateResumes={() => undefined} />
      </ToastProvider>,
      host,
    );

    expect(await waitFor(() => host.querySelector('[data-testid="application-overview-source-link"]') != null)).toBe(true);
    expect(host.querySelector<HTMLAnchorElement>('[data-testid="application-overview-source-link"]')?.href).toBe(sourceUrl);
  });

  it('persists manual résumé edits from the inline editor', async () => {
    const appId = await applicationRepo.create(newApplication({ company: 'Acme', role: 'Platform Engineer' }));
    render(
      <ToastProvider>
        <ApplicationView appId={appId} initialTab="resume" onBack={() => undefined} onNavigateResumes={() => undefined} />
      </ToastProvider>,
      host,
    );

    expect(await waitFor(() => host.querySelector<HTMLButtonElement>('[data-testid="application-resume-edit"]') != null)).toBe(true);
    host.querySelector<HTMLButtonElement>('[data-testid="application-resume-edit"]')?.click();

    editText(await waitForEditable('resume-editor-summary'), 'Tailored platform systems summary.');
    await tick();
    // Unmounting flushes the debounced autosave — the only save path now.
    render(null, host);

    expect(
      await waitFor(async () => {
        const app = await applicationRepo.get(appId);
        if (app?.resumeOverlayId == null) return false;
        return (await resumeRepo.getOverlay(app.resumeOverlayId))?.editedDocument?.summary === 'Tailored platform systems summary.';
      }),
    ).toBe(true);
  });

  it('keeps overview inputs focused while async field edits persist', async () => {
    const appId = await applicationRepo.create(newApplication({ company: '', role: 'Engineer' }));
    render(
      <ToastProvider>
        <ApplicationView appId={appId} onBack={() => undefined} onNavigateResumes={() => undefined} />
      </ToastProvider>,
      host,
    );

    const company = await waitForInput('application-overview-company');
    company.focus();
    inputText(company, 'A');

    expect(await waitFor(async () => (await applicationRepo.get(appId))?.company === 'A')).toBe(true);
    await tick();
    expect(host.querySelector('[data-testid="application-loading"]')).toBeNull();
    expect(host.querySelector<HTMLInputElement>('[data-testid="application-overview-company"]')).toBe(company);
    expect(document.activeElement).toBe(company);

    inputText(company, 'Acme');

    expect(await waitFor(async () => (await applicationRepo.get(appId))?.company === 'Acme')).toBe(true);
    await tick();
    expect(host.querySelector<HTMLInputElement>('[data-testid="application-overview-company"]')).toBe(company);
    expect(document.activeElement).toBe(company);
    expect(company.value).toBe('Acme');

    const notes = host.querySelector<HTMLTextAreaElement>('[data-testid="application-overview-notes"]');
    expect(notes).toBeTruthy();
    if (!notes) throw new Error('Missing notes textarea');
    notes.focus();
    inputText(notes, 'Follow up');

    expect(await waitFor(async () => (await applicationRepo.get(appId))?.notes === 'Follow up')).toBe(true);
    await tick();
    expect(host.querySelector<HTMLTextAreaElement>('[data-testid="application-overview-notes"]')).toBe(notes);
    expect(document.activeElement).toBe(notes);
    expect(notes.value).toBe('Follow up');
  });

  it('keeps visited tab panels mounted so unsaved drafts survive tab switches', async () => {
    const appId = await applicationRepo.create(newApplication({ company: 'Acme', role: 'Engineer' }));
    render(
      <ToastProvider>
        <ApplicationView appId={appId} onBack={() => undefined} onNavigateResumes={() => undefined} />
      </ToastProvider>,
      host,
    );

    // Start an unsaved JD draft on the overview tab.
    expect(await waitFor(() => host.querySelector('[data-testid="application-overview-jd-edit"]') != null)).toBe(true);
    host.querySelector<HTMLButtonElement>('[data-testid="application-overview-jd-edit"]')?.click();
    await tick();
    const jd = host.querySelector<HTMLTextAreaElement>('[data-testid="application-overview-jd-textarea"]');
    if (!jd) throw new Error('Missing JD textarea');
    inputText(jd, 'Unsaved JD draft');
    await tick();

    // Switch away: overview stays in the DOM, just hidden.
    host.querySelector<HTMLButtonElement>('[data-testid="application-tablist-tab-fit"]')?.click();
    expect(await waitFor(() => host.querySelector<HTMLElement>('[data-testid="application-tab-panel-fit"]')?.hidden === false)).toBe(true);
    expect(host.querySelector<HTMLElement>('[data-testid="application-tab-panel-overview"]')?.hidden).toBe(true);

    // Switch back: same textarea, draft intact, still in edit mode.
    host.querySelector<HTMLButtonElement>('[data-testid="application-tablist-tab-overview"]')?.click();
    await tick();
    expect(host.querySelector<HTMLElement>('[data-testid="application-tab-panel-overview"]')?.hidden).toBe(false);
    expect(host.querySelector<HTMLElement>('[data-testid="application-tab-panel-fit"]')?.hidden).toBe(true);
    expect(host.querySelector<HTMLTextAreaElement>('[data-testid="application-overview-jd-textarea"]')).toBe(jd);
    expect(jd.value).toBe('Unsaved JD draft');
  });

  it('marks a saved application as applied from the header', async () => {
    const appId = await applicationRepo.create(newApplication({ company: 'Acme', role: 'Engineer' }));
    render(
      <ToastProvider>
        <ApplicationView appId={appId} onBack={() => undefined} onNavigateResumes={() => undefined} />
      </ToastProvider>,
      host,
    );

    expect(await waitFor(() => host.querySelector('[data-testid="application-header-mark-applied"]') != null)).toBe(true);
    host.querySelector<HTMLButtonElement>('[data-testid="application-header-mark-applied"]')?.click();

    expect(await waitFor(async () => (await applicationRepo.get(appId))?.stage === 'applied')).toBe(true);
    // Once past 'saved', the one-click button disappears and the stage pill reflects the move.
    expect(
      await waitFor(
        () => host.querySelector('[data-testid="application-header-stage-trigger"]')?.textContent?.includes('Applied') ?? false,
      ),
    ).toBe(true);
    expect(host.querySelector('[data-testid="application-header-mark-applied"]')).toBeNull();
  });

  it('changes the stage from the status-bar stage pill', async () => {
    const appId = await applicationRepo.create(newApplication({ company: 'Acme', role: 'Engineer', stage: 'applied' }));
    render(
      <ToastProvider>
        <ApplicationView appId={appId} onBack={() => undefined} onNavigateResumes={() => undefined} />
      </ToastProvider>,
      host,
    );

    expect(await waitFor(() => host.querySelector('[data-testid="application-header-stage-trigger"]') != null)).toBe(true);
    host.querySelector<HTMLButtonElement>('[data-testid="application-header-stage-trigger"]')?.click();
    await tick();
    const option = host.querySelector<HTMLButtonElement>('[data-testid="application-header-stage-option-interview"]');
    expect(option?.getAttribute('role')).toBe('menuitemradio');
    option?.click();

    expect(await waitFor(async () => (await applicationRepo.get(appId))?.stage === 'interview')).toBe(true);
    expect(host.querySelector('[data-testid="application-header-stage-trigger"]')?.textContent).toContain('Interview');
  });

  it('shows an overdue due chip and a source link in the header', async () => {
    const sourceUrl = 'https://example.com/jobs/engineer';
    const appId = await applicationRepo.create(
      newApplication({
        company: 'Acme',
        role: 'Engineer',
        stage: 'applied',
        sourceUrl,
        nextActionAt: new Date(Date.now() - 86_400_000).toISOString(),
      }),
    );
    render(
      <ToastProvider>
        <ApplicationView appId={appId} onBack={() => undefined} onNavigateResumes={() => undefined} />
      </ToastProvider>,
      host,
    );

    expect(await waitFor(() => host.querySelector('[data-testid="application-header-due"]') != null)).toBe(true);
    // The chip shows the date only; overdue is carried by tone + attributes.
    expect(host.querySelector('[data-testid="application-header-due"]')?.getAttribute('data-due')).toBe('overdue');
    // The source link lives in the header overflow menu.
    host.querySelector<HTMLButtonElement>('[data-testid="application-header-menu-trigger"]')?.click();
    await tick();
    expect(host.querySelector<HTMLAnchorElement>('[data-testid="application-header-source-link"]')?.href).toBe(sourceUrl);
  });

  it('deletes the application only after ConfirmDialog confirmation', async () => {
    const appId = await applicationRepo.create(newApplication({ company: 'Acme', role: 'Engineer' }));
    let backed = false;
    render(
      <ToastProvider>
        <ApplicationView
          appId={appId}
          onBack={() => {
            backed = true;
          }}
          onNavigateResumes={() => undefined}
        />
      </ToastProvider>,
      host,
    );

    // Delete moved into the header overflow menu.
    expect(await waitFor(() => host.querySelector('[data-testid="application-header-menu-trigger"]') != null)).toBe(true);
    host.querySelector<HTMLButtonElement>('[data-testid="application-header-menu-trigger"]')?.click();
    await tick();
    host.querySelector<HTMLButtonElement>('[data-testid="application-overview-delete"]')?.click();
    await tick();

    expect(host.querySelector('[data-testid="confirm-message"]')).toBeTruthy();
    expect(await applicationRepo.get(appId)).toBeTruthy();

    host.querySelector<HTMLButtonElement>('[data-testid="confirm-accept"]')?.click();
    expect(await waitFor(async () => (await applicationRepo.get(appId)) == null)).toBe(true);
    expect(backed).toBe(true);
  });

  it('navigates from the fit report to the résumé and brief tabs', async () => {
    const appId = await applicationRepo.create(newApplication({ company: 'Acme', role: 'Engineer' }));
    await compatibilityRepo.upsert({
      applicationId: appId,
      overallScore: 62,
      dimensions: [{ name: 'Skills', weight: 50, score: 60, rationale: '' }],
      matchedStrengths: [],
      gaps: [{ requirement: 'Kubernetes', type: 'must-have', note: '' }],
      recommendations: [],
      assumptions: [],
      model: 'openai/gpt-4o-mini',
      createdAt: nowIso(),
    });
    render(
      <ToastProvider>
        <ApplicationView appId={appId} initialTab="fit" onBack={() => undefined} onNavigateResumes={() => undefined} />
      </ToastProvider>,
      host,
    );

    expect(await waitFor(() => host.querySelector('[data-testid="application-compatibility-report"]') != null)).toBe(true);
    expect(host.querySelector('[data-testid="application-compatibility-run"]')?.textContent).toContain('Re-check fit');
    expect(host.querySelectorAll('[data-testid^="application-compatibility-band-"]').length).toBe(3);

    host.querySelector<HTMLButtonElement>('[data-testid="application-compatibility-goto-resume"]')?.click();
    expect(await waitFor(() => host.querySelector<HTMLElement>('[data-testid="application-tab-panel-resume"]')?.hidden === false)).toBe(
      true,
    );
    expect(host.querySelector<HTMLElement>('[data-testid="application-tab-panel-fit"]')?.hidden).toBe(true);

    host.querySelector<HTMLButtonElement>('[data-testid="application-tablist-tab-fit"]')?.click();
    await tick();
    host.querySelector<HTMLButtonElement>('[data-testid="application-compatibility-goto-brief"]')?.click();
    expect(await waitFor(() => host.querySelector<HTMLElement>('[data-testid="application-tab-panel-brief"]')?.hidden === false)).toBe(
      true,
    );
  });

  it('shows a fit cost estimate for the selected résumé when a JD exists and cost warnings are on', async () => {
    const appId = await applicationRepo.create(newApplication({ company: 'Acme', role: 'Engineer' }));
    await resumeRepo.createMaster('Backend Engineer résumé');
    const jdId = await jdRepo.create({
      applicationId: appId,
      company: 'Acme',
      title: 'Engineer',
      location: '',
      text: 'We need TypeScript and Kubernetes.',
      sourceUrl: '',
      capturedAt: nowIso(),
    });
    await applicationRepo.update(appId, { jdSnapshotId: jdId });
    render(
      <ToastProvider>
        <ApplicationView appId={appId} initialTab="fit" onBack={() => undefined} onNavigateResumes={() => undefined} />
      </ToastProvider>,
      host,
    );

    expect(await waitFor(() => host.querySelector('[data-testid="application-compatibility-estimate"]') != null)).toBe(true);
    expect(host.querySelector('[data-testid="application-compatibility-estimate"]')?.textContent).toMatch(/~\$\d/);
    expect(host.querySelector('[data-testid="application-compatibility-run"]')?.textContent).toContain('Check fit');
    // A visible label makes clear the dropdown is what fit is scored against.
    expect(host.querySelector('[data-testid="application-compatibility-resume-picker-label"]')?.textContent).toContain('Score fit for');
    // The picker lists the saved master and the run button is enabled to score it.
    const select = host.querySelector<HTMLSelectElement>('[data-testid="application-compatibility-resume-select"]');
    expect(select?.options.length).toBe(1);
    expect(select?.options[0]?.textContent).toBe('Backend Engineer résumé');
    expect(host.querySelector<HTMLButtonElement>('[data-testid="application-compatibility-run"]')?.disabled).toBe(false);
  });

  it('prompts to create a résumé and disables scoring when the user has none', async () => {
    const appId = await applicationRepo.create(newApplication({ company: 'Acme', role: 'Engineer' }));
    const jdId = await jdRepo.create({
      applicationId: appId,
      company: 'Acme',
      title: 'Engineer',
      location: '',
      text: 'We need TypeScript and Kubernetes.',
      sourceUrl: '',
      capturedAt: nowIso(),
    });
    await applicationRepo.update(appId, { jdSnapshotId: jdId });
    let navigatedToResumes = false;
    render(
      <ToastProvider>
        <ApplicationView
          appId={appId}
          initialTab="fit"
          onBack={() => undefined}
          onNavigateResumes={() => {
            navigatedToResumes = true;
          }}
        />
      </ToastProvider>,
      host,
    );

    expect(await waitFor(() => host.querySelector('[data-testid="application-compatibility-empty-resume"]') != null)).toBe(true);
    expect(host.querySelector('[data-testid="application-compatibility-resume-select"]')).toBeNull();
    expect(host.querySelector<HTMLButtonElement>('[data-testid="application-compatibility-run"]')?.disabled).toBe(true);

    host.querySelector<HTMLButtonElement>('[data-testid="application-compatibility-create-resume"]')?.click();
    expect(navigatedToResumes).toBe(true);
  });

  it('blocks scoring an empty résumé and points the user to fill it in', async () => {
    const appId = await applicationRepo.create(newApplication({ company: 'Acme', role: 'Engineer' }));
    await resumeRepo.createMaster('Backend Engineer résumé'); // name only — no experience or skills
    const jdId = await jdRepo.create({
      applicationId: appId,
      company: 'Acme',
      title: 'Engineer',
      location: '',
      text: 'We need TypeScript and Kubernetes.',
      sourceUrl: '',
      capturedAt: nowIso(),
    });
    await applicationRepo.update(appId, { jdSnapshotId: jdId });
    let navigatedToResumes = false;
    render(
      <ToastProvider>
        <ApplicationView
          appId={appId}
          initialTab="fit"
          onBack={() => undefined}
          onNavigateResumes={() => {
            navigatedToResumes = true;
          }}
        />
      </ToastProvider>,
      host,
    );

    // The empty résumé is flagged inline so the 0-score trap is visible up front.
    expect(await waitFor(() => host.querySelector('[data-testid="application-compatibility-empty-selected"]') != null)).toBe(true);

    // Clicking through anyway routes the user to fill the résumé instead of scoring a blank one.
    host.querySelector<HTMLButtonElement>('[data-testid="application-compatibility-run"]')?.click();
    expect(await waitFor(() => navigatedToResumes)).toBe(true);
    // No report is ever written for the empty résumé.
    expect(await compatibilityRepo.forApplication(appId)).toBeUndefined();
  });

  it('defaults the picker to the first non-empty résumé', async () => {
    const appId = await applicationRepo.create(newApplication({ company: 'Acme', role: 'Engineer' }));
    const filled: ResumeDocument = {
      ...emptyResumeDocument(),
      contact: { ...emptyResumeDocument().contact, fullName: 'Ada Lovelace' },
      skills: ['TypeScript'],
    };
    // Created first (older) so the blank master below is the freshest — the old
    // default (most-recently-edited) would have picked the blank one.
    const filledId = await resumeRepo.createMaster('Backend Engineer résumé', filled);
    await resumeRepo.createMaster('Blank draft');
    render(
      <ToastProvider>
        <ApplicationView appId={appId} initialTab="fit" onBack={() => undefined} onNavigateResumes={() => undefined} />
      </ToastProvider>,
      host,
    );

    const defaulted = await waitFor(() => {
      const el = host.querySelector<HTMLSelectElement>('[data-testid="application-compatibility-resume-select"]');
      return el != null && el.value === String(filledId);
    });
    expect(defaulted).toBe(true);
    // The non-empty résumé is selected, so no empty-résumé warning shows.
    expect(host.querySelector('[data-testid="application-compatibility-empty-selected"]')).toBeNull();
  });

  it('suggests adding the JD first, then navigates from toolkit chips', async () => {
    const appId = await applicationRepo.create(newApplication({ company: 'Acme', role: 'Engineer' }));
    render(
      <ToastProvider>
        <ApplicationView appId={appId} onBack={() => undefined} onNavigateResumes={() => undefined} />
      </ToastProvider>,
      host,
    );

    // No JD → the next-step ladder's first rung.
    expect(await waitFor(() => host.querySelector('[data-testid="application-overview-next-suggestion"]') != null)).toBe(true);
    expect(host.querySelector('[data-testid="application-overview-next-suggestion"]')?.textContent).toContain('Add the job description');

    host.querySelector<HTMLButtonElement>('[data-testid="application-overview-tool-resume"]')?.click();
    expect(await waitFor(() => host.querySelector<HTMLElement>('[data-testid="application-tab-panel-resume"]')?.hidden === false)).toBe(
      true,
    );
  });

  it('shows the reminder as the next step and clears it with Done', async () => {
    const appId = await applicationRepo.create(
      newApplication({
        company: 'Acme',
        role: 'Engineer',
        nextActionAt: new Date(Date.now() + 86_400_000).toISOString(),
        nextActionNote: 'Ping recruiter',
      }),
    );
    render(
      <ToastProvider>
        <ApplicationView appId={appId} onBack={() => undefined} onNavigateResumes={() => undefined} />
      </ToastProvider>,
      host,
    );

    expect(await waitFor(() => host.querySelector('[data-testid="application-overview-next-summary"]') != null)).toBe(true);
    expect(host.querySelector('[data-testid="application-overview-next-summary"]')?.textContent).toContain('Ping recruiter');

    host.querySelector<HTMLButtonElement>('[data-testid="application-overview-next-done"]')?.click();
    expect(
      await waitFor(async () => {
        const app = await applicationRepo.get(appId);
        return app?.nextActionAt === null && app?.nextActionNote === '';
      }),
    ).toBe(true);
    // With the reminder gone, the suggestion ladder takes over again.
    expect(await waitFor(() => host.querySelector('[data-testid="application-overview-next-suggestion"]') != null)).toBe(true);
  });

  it('re-selects the résumé a saved report was scored against', async () => {
    const appId = await applicationRepo.create(newApplication({ company: 'Acme', role: 'Engineer' }));
    await resumeRepo.createMaster('Backend Engineer résumé');
    const staffId = await resumeRepo.createMaster('Staff / Leadership résumé');
    await compatibilityRepo.upsert({
      applicationId: appId,
      overallScore: 71,
      dimensions: [{ name: 'Skills', weight: 100, score: 71, rationale: '' }],
      matchedStrengths: [],
      gaps: [],
      recommendations: [],
      assumptions: [],
      resumeId: staffId,
      resumeName: 'Staff / Leadership résumé',
      model: 'openai/gpt-4o-mini',
      createdAt: nowIso(),
    });
    render(
      <ToastProvider>
        <ApplicationView appId={appId} initialTab="fit" onBack={() => undefined} onNavigateResumes={() => undefined} />
      </ToastProvider>,
      host,
    );

    const matched = await waitFor(() => {
      const el = host.querySelector<HTMLSelectElement>('[data-testid="application-compatibility-resume-select"]');
      return el != null && el.value === String(staffId);
    });
    expect(matched).toBe(true);
    expect(host.querySelector('[data-testid="application-compatibility-scored-resume"]')?.textContent).toContain(
      'Staff / Leadership résumé',
    );
  });
});

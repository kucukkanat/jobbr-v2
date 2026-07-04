import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render } from 'preact';
import { ToastProvider } from '@/ui/components/toast';
import { CopilotDB, __setDb } from '@/lib/storage/db';
import { resumeRepo } from '@/lib/storage/repos';
import { ResumesView, ResumeMasterEditor } from './ResumesView';

// Mounts the real Résumés manager against happy-dom + fake-indexeddb and drives it
// through the shared résumé component (create → edit → profile-seeded preview).

let counter = 0;
let host: HTMLDivElement;

beforeEach(() => {
  __setDb(new CopilotDB(`resumes-view-${counter++}`));
  host = document.createElement('div');
  document.body.appendChild(host);
});

afterEach(() => {
  render(null, host);
  host.remove();
  __setDb(null);
});

const tick = () => new Promise((r) => setTimeout(r, 0));
const buttonByText = (text: string) => Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.includes(text));

async function waitFor(predicate: () => boolean, tries = 60): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    if (predicate()) return true;
    await tick();
  }
  return predicate();
}

describe('ResumesView', () => {
  it('shows the empty state when there are no résumés', async () => {
    render(
      <ToastProvider>
        <ResumesView />
      </ToastProvider>,
      host,
    );
    expect(await waitFor(() => host.textContent?.includes('No résumés yet') === true)).toBe(true);
    expect(buttonByText('Import from file')).toBeTruthy();
  });

  it('creates a blank résumé and opens it in the shared editor', async () => {
    render(
      <ToastProvider>
        <ResumesView />
      </ToastProvider>,
      host,
    );
    await waitFor(() => buttonByText('New résumé') != null);
    buttonByText('New résumé')?.click();

    // The shared ResumeEditor sections + the panel's export bar / toggle render.
    expect(await waitFor(() => host.textContent?.includes('Work experience') === true)).toBe(true);
    expect(host.textContent).toContain('Skills');
    expect(buttonByText('Copy')).toBeTruthy(); // ResumeExportBar
    expect(buttonByText('Preview')).toBeTruthy(); // ResumeDocumentPanel toggle (starts in edit mode)
    expect(buttonByText('Save')).toBeTruthy();

    // The shared editor's add affordances build blank structured rows.
    buttonByText('Add role')?.click();
    expect(await waitFor(() => host.querySelector('[data-testid^="resume-editor-work-"][data-testid$="-title"]') != null)).toBe(true);
    const adds = Array.from(host.querySelectorAll('button')).filter((b) => b.textContent?.trim() === 'Add');
    adds[adds.length - 1]?.click(); // Education "Add" (Links "Add" is first)
    expect(await waitFor(() => host.querySelector('[data-testid^="resume-editor-education-"][data-testid$="-school"]') != null)).toBe(true);
  });

  it('opens the import-from-file modal, then closes it on cancel', async () => {
    render(
      <ToastProvider>
        <ResumesView />
      </ToastProvider>,
      host,
    );
    await waitFor(() => buttonByText('From File') != null);
    buttonByText('From File')?.click();

    // The modal offers a local file dropzone and a paste fallback.
    expect(await waitFor(() => host.querySelector('[data-testid="resumes-import-file-dropzone"]') != null)).toBe(true);
    expect(host.querySelector('[data-testid="resumes-import-file-input"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="resumes-import-text"]')).toBeTruthy();

    // Extraction is gated on having text to hand to the AI.
    expect(host.querySelector<HTMLButtonElement>('[data-testid="resumes-import-extract"]')?.disabled).toBe(true);

    host.querySelector<HTMLButtonElement>('[data-testid="resumes-import-cancel"]')?.click();
    expect(await waitFor(() => host.querySelector('[data-testid="resumes-import-file-dropzone"]') == null)).toBe(true);
  });

  it('shows a skeleton on first load instead of flashing the empty state', async () => {
    render(
      <ToastProvider>
        <ResumesView />
      </ToastProvider>,
      host,
    );
    // Synchronously after mount the live query has not resolved yet.
    expect(host.querySelector('[data-testid="resumes-loading"]')).toBeTruthy();
    expect(host.textContent).not.toContain('No résumés yet');
    expect(await waitFor(() => host.querySelector('[data-testid="resumes-loading"]') == null)).toBe(true);
    expect(host.textContent).toContain('No résumés yet');
  });

  it('deletes a résumé through ConfirmDialog (cancel keeps it, confirm removes it)', async () => {
    const id = await resumeRepo.createMaster('Doomed');
    render(
      <ToastProvider>
        <ResumesView />
      </ToastProvider>,
      host,
    );
    const deleteBtn = () => host.querySelector<HTMLButtonElement>(`[data-testid="resume-card-${id}-delete"]`);
    await waitFor(() => deleteBtn() != null);

    deleteBtn()?.click();
    expect(await waitFor(() => host.querySelector('[data-testid="confirm-message"]') != null)).toBe(true);
    host.querySelector<HTMLButtonElement>('[data-testid="confirm-cancel"]')?.click();
    expect(await waitFor(() => host.querySelector('[data-testid="confirm-message"]') == null)).toBe(true);
    expect(host.querySelector(`[data-testid="resume-card-${id}"]`)).toBeTruthy();

    deleteBtn()?.click();
    await waitFor(() => host.querySelector('[data-testid="confirm-accept"]') != null);
    host.querySelector<HTMLButtonElement>('[data-testid="confirm-accept"]')?.click();
    expect(await waitFor(() => host.querySelector(`[data-testid="resume-card-${id}"]`) == null)).toBe(true);
  });

  it('duplicates a résumé, toasts, and opens the copy for editing', async () => {
    const id = await resumeRepo.createMaster('Base');
    render(
      <ToastProvider>
        <ResumesView />
      </ToastProvider>,
      host,
    );
    await waitFor(() => host.querySelector(`[data-testid="resume-card-${id}-duplicate"]`) != null);
    host.querySelector<HTMLButtonElement>(`[data-testid="resume-card-${id}-duplicate"]`)?.click();

    const nameInput = () => host.querySelector<HTMLInputElement>('[data-testid="resume-master-name"]');
    expect(await waitFor(() => nameInput()?.value === 'Base (copy)')).toBe(true);
    expect(host.querySelector('[data-testid="toast-success"]')?.textContent).toContain('Duplicated — editing the copy.');
  });

  it('opens a résumé card with the keyboard (Enter on the focusable card)', async () => {
    const id = await resumeRepo.createMaster('Key nav');
    render(
      <ToastProvider>
        <ResumesView />
      </ToastProvider>,
      host,
    );
    await waitFor(() => host.querySelector(`[data-testid="resume-card-${id}"]`) != null);
    const card = host.querySelector<HTMLElement>(`[data-testid="resume-card-${id}"]`);
    expect(card?.getAttribute('role')).toBe('button');
    expect(card?.tabIndex).toBe(0);
    card?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(await waitFor(() => host.querySelector(`[data-testid="resume-master-editor-${id}"]`) != null)).toBe(true);
  });

  it('shows a not-found state with a Back action when the master id is stale', async () => {
    let backs = 0;
    render(
      <ToastProvider>
        <ResumeMasterEditor id={9999} onBack={() => backs++} />
      </ToastProvider>,
      host,
    );
    expect(await waitFor(() => host.textContent?.includes('This résumé no longer exists') === true)).toBe(true);
    host.querySelector<HTMLButtonElement>('[data-testid="resume-master-missing-back"]')?.click();
    expect(backs).toBe(1);
  });
});

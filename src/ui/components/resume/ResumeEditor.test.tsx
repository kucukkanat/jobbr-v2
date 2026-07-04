import { describe, it, expect, afterEach } from 'vitest';
import { render } from 'preact';
import { useState } from 'preact/hooks';
import { emptyResumeDocument } from '@/lib/domain/factories';
import type { ResumeDocument, WorkExperience } from '@/lib/domain/types';
import { ResumeEditor } from './ResumeEditor';

let host: HTMLDivElement;
let current: ResumeDocument;

afterEach(() => {
  render(null, host);
  host.remove();
});

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function mount(seed: ResumeDocument): void {
  current = seed;
  host = document.createElement('div');
  document.body.appendChild(host);

  function Harness() {
    const [doc, setDoc] = useState(seed);
    current = doc;
    return (
      <ResumeEditor
        value={doc}
        onChange={(next) => {
          current = next;
          setDoc(next);
        }}
      />
    );
  }

  render(<Harness />, host);
}

function required<T extends Element>(value: T | null, label: string): T {
  if (!value) throw new Error(`Missing ${label}`);
  return value;
}

function editable(testId: string): HTMLElement {
  return required(host.querySelector<HTMLElement>(`[data-testid="${testId}"]`), testId);
}

async function edit(testId: string, text: string): Promise<void> {
  const el = editable(testId);
  el.textContent = text;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  await tick();
}

function click(testId: string): void {
  required(host.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`), testId).click();
}

function firstWork(): WorkExperience {
  const work = current.work[0];
  if (!work) throw new Error('Expected a work item');
  return work;
}

describe('ResumeEditor', () => {
  it('writes contenteditable contact and summary text into the document', async () => {
    mount(emptyResumeDocument());

    expect(editable('resume-editor-contact-full-name').contentEditable).toBe('plaintext-only');

    await edit('resume-editor-contact-full-name', 'Ada Lovelace');
    await edit('resume-editor-contact-headline', 'Systems Engineer');
    await edit('resume-editor-summary', 'Builds reliable tools for applied math.');

    expect(current.contact.fullName).toBe('Ada Lovelace');
    expect(current.contact.headline).toBe('Systems Engineer');
    expect(current.summary).toBe('Builds reliable tools for applied math.');
  });

  it('adds, edits, and removes nested resume content inline', async () => {
    mount(emptyResumeDocument());

    click('resume-editor-add-work');
    await tick();
    await edit(`resume-editor-work-${firstWork().id}-title`, 'Staff Engineer');
    await edit(`resume-editor-work-${firstWork().id}-company`, 'Acme');
    click(`resume-editor-work-${firstWork().id}-add-bullet`);
    await tick();
    await edit(`resume-editor-work-${firstWork().id}-bullet-0-text`, 'Cut build time by 40%.');

    click('resume-editor-add-education');
    await tick();
    const education = current.education[0];
    if (!education) throw new Error('Expected an education item');
    await edit(`resume-editor-education-${education.id}-school`, 'MIT');

    click('resume-editor-skills-add');
    await tick();
    await edit('resume-editor-skills-chip-0-text', 'TypeScript');

    expect(firstWork()).toMatchObject({
      title: 'Staff Engineer',
      company: 'Acme',
      bullets: ['Cut build time by 40%.'],
    });
    expect(current.education[0]?.school).toBe('MIT');
    expect(current.skills).toEqual(['TypeScript']);

    click(`resume-editor-work-${firstWork().id}-bullet-0-remove`);
    await tick();
    expect(firstWork().bullets).toEqual([]);
  });
});

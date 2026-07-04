import { describe, it, expect } from 'vitest';
import { deriveContent, masterForPrompt, applyDiffs, renderText, renderMarkdown } from './render';
import { emptyResumeDocument } from '@/lib/domain/factories';
import type { ResumeDocument, ResumeDiff } from '@/lib/domain/types';

function sampleProfile(): ResumeDocument {
  const p = emptyResumeDocument();
  p.contact = { fullName: 'Ada Lovelace', email: 'ada@x.com', phone: '555', location: 'London', headline: 'Engineer' };
  p.summary = 'Original summary.';
  p.work = [
    {
      id: 'w1',
      company: 'Acme',
      title: 'Engineer',
      location: 'London',
      startDate: '2020-01',
      endDate: null,
      bullets: ['Did a thing', 'Did another thing'],
    },
  ];
  p.skills = ['TS', 'Rust'];
  p.education = [{ id: 'e1', school: 'MIT', degree: 'BSc', field: 'CS', startDate: '2016', endDate: '2020', notes: '' }];
  p.links = [{ label: 'GitHub', url: 'https://gh.com/ada' }];
  return p;
}

const diff = (partial: Partial<ResumeDiff>): ResumeDiff => ({
  id: 'd',
  op: 'replace',
  target: 'bullet',
  rationale: '',
  status: 'accepted',
  ...partial,
});

describe('deriveContent', () => {
  it('builds a contact line and experiences with stable ids', () => {
    const m = deriveContent(sampleProfile());
    expect(m.name).toBe('Ada Lovelace');
    expect(m.contactLine).toContain('ada@x.com');
    expect(m.contactLine).toContain('https://gh.com/ada');
    expect(m.experiences[0]?.id).toBe('w1');
    expect(m.experiences[0]?.dates).toBe('2020-01 – Present');
    expect(m.education[0]).toBe('BSc, CS, MIT');
  });
});

describe('masterForPrompt', () => {
  it('projects summary + experiences (id/title/company/bullets) from work', () => {
    expect(masterForPrompt(sampleProfile())).toEqual({
      summary: 'Original summary.',
      experiences: [{ id: 'w1', title: 'Engineer', company: 'Acme', bullets: ['Did a thing', 'Did another thing'] }],
    });
  });
});

describe('applyDiffs', () => {
  it('only applies accepted diffs', () => {
    const out = applyDiffs(sampleProfile(), [
      diff({ op: 'replace', experienceId: 'w1', before: 'Did a thing', after: 'Shipped a thing', status: 'accepted' }),
      diff({ op: 'replace', experienceId: 'w1', before: 'Did another thing', after: 'NOPE', status: 'rejected' }),
    ]);
    expect(out.work[0]?.bullets).toEqual(['Shipped a thing', 'Did another thing']);
  });

  it('adds, removes, and replaces bullets', () => {
    const out = applyDiffs(sampleProfile(), [
      diff({ op: 'add', experienceId: 'w1', after: 'New bullet', status: 'accepted' }),
      diff({ op: 'remove', experienceId: 'w1', before: 'Did a thing', status: 'accepted' }),
    ]);
    expect(out.work[0]?.bullets).toContain('New bullet');
    expect(out.work[0]?.bullets).not.toContain('Did a thing');
  });

  it('ignores diffs targeting an unknown experience', () => {
    const out = applyDiffs(sampleProfile(), [diff({ op: 'add', experienceId: 'nope', after: 'X', status: 'accepted' })]);
    expect(out.work[0]?.bullets).toEqual(['Did a thing', 'Did another thing']);
  });

  it('appends a replacement when the original bullet is absent', () => {
    const out = applyDiffs(sampleProfile(), [
      diff({ op: 'replace', experienceId: 'w1', before: 'missing', after: 'Added via replace', status: 'accepted' }),
    ]);
    expect(out.work[0]?.bullets).toContain('Added via replace');
  });

  it('replaces and clears the summary', () => {
    expect(applyDiffs(sampleProfile(), [diff({ target: 'summary', op: 'replace', after: 'Tailored.', status: 'accepted' })]).summary).toBe(
      'Tailored.',
    );
    expect(applyDiffs(sampleProfile(), [diff({ target: 'summary', op: 'remove', status: 'accepted' })]).summary).toBe('');
  });

  it('does not mutate the input document', () => {
    const p = sampleProfile();
    applyDiffs(p, [diff({ op: 'add', experienceId: 'w1', after: 'X', status: 'accepted' })]);
    expect(p.work[0]?.bullets).toEqual(['Did a thing', 'Did another thing']);
  });
});

describe('render', () => {
  it('omits empty dates and tolerates an add-summary diff without text', () => {
    const p = emptyResumeDocument();
    p.work = [{ id: 'w1', company: 'Acme', title: 'Eng', location: '', startDate: '', endDate: null, bullets: ['b'] }];
    expect(renderText(deriveContent(p))).toContain('Eng, Acme'); // no "( … )" dates suffix
    expect(renderText(deriveContent(p))).not.toContain('()');
    expect(renderMarkdown(deriveContent(p))).toContain('### Eng — Acme');
    // 'add' to the summary with no `after` keeps the current (empty) summary.
    expect(applyDiffs(p, [diff({ target: 'summary', op: 'add', status: 'accepted' })]).summary).toBe('');
  });

  it('renders ATS-safe plain text with sections', () => {
    const txt = renderText(deriveContent(sampleProfile()));
    expect(txt).toContain('SUMMARY');
    expect(txt).toContain('EXPERIENCE');
    expect(txt).toContain('- Did a thing');
    expect(txt).toContain('EDUCATION');
    expect(txt).toContain('SKILLS');
  });
  it('renders markdown headings', () => {
    const md = renderMarkdown(deriveContent(sampleProfile()));
    expect(md).toContain('# Ada Lovelace');
    expect(md).toContain('## Experience');
    expect(md).toContain('## Education');
  });
});

/**
 * Résumé derivation + ATS-safe rendering (PRD §8.3). The editable shape is the
 * structured `ResumeDocument`; here we flatten it to renderable `ResumeContent`,
 * apply accepted tailoring diffs, and render single-column plain text / Markdown
 * (ATS-safe). Pure functions — unit-testable without a DOM.
 */

import type { ResumeContent, ResumeDiff, ResumeDocument, WorkExperience } from '@/lib/domain/types';

export type { ResumeContent } from '@/lib/domain/types';

function dateRange(w: WorkExperience): string {
  const end = w.endDate ?? 'Present';
  return [w.startDate, end].filter(Boolean).join(' – ');
}

/** Flatten a structured résumé document into renderable/exportable content. */
export function deriveContent(doc: ResumeDocument): ResumeContent {
  const c = doc.contact;
  const contactLine = [c.email, c.phone, c.location, ...doc.links.map((l) => l.url)].filter(Boolean).join('  •  ');
  return {
    name: c.fullName,
    headline: c.headline,
    contactLine,
    summary: doc.summary,
    experiences: doc.work.map((w) => ({
      id: w.id,
      title: w.title,
      company: w.company,
      location: w.location,
      dates: dateRange(w),
      bullets: [...w.bullets],
    })),
    education: doc.education.map((e) => [e.degree, e.field, e.school].filter(Boolean).join(', ')),
    skills: [...doc.skills],
  };
}

/** A compact JSON the tailoring model edits against (stable ids for diffs). */
export function masterForPrompt(doc: ResumeDocument): unknown {
  return {
    summary: doc.summary,
    experiences: doc.work.map((w) => ({ id: w.id, title: w.title, company: w.company, bullets: w.bullets })),
  };
}

/**
 * Apply the set of ACCEPTED diffs to a base document, returning a tailored
 * document. Only `accepted` diffs take effect; proposed/rejected are ignored.
 */
export function applyDiffs(base: ResumeDocument, diffs: ResumeDiff[]): ResumeDocument {
  let summary = base.summary;
  const work = base.work.map((w) => ({ ...w, bullets: [...w.bullets] }));

  for (const d of diffs) {
    if (d.status !== 'accepted') continue;
    if (d.target === 'summary') {
      if (d.op === 'replace' || d.op === 'add') summary = d.after ?? summary;
      else if (d.op === 'remove') summary = '';
      continue;
    }
    const exp = work.find((w) => w.id === d.experienceId);
    if (!exp) continue;
    if (d.op === 'add' && d.after) {
      exp.bullets.push(d.after);
    } else if (d.op === 'remove' && d.before) {
      exp.bullets = exp.bullets.filter((b) => b !== d.before);
    } else if (d.op === 'replace' && d.before != null) {
      const idx = exp.bullets.indexOf(d.before);
      if (idx >= 0 && d.after != null) exp.bullets[idx] = d.after;
      else if (d.after != null) exp.bullets.push(d.after);
    }
  }
  return { ...base, summary, work };
}

/** Render as plain text — the copy-as-plain-text target for web forms. */
export function renderText(content: ResumeContent): string {
  const lines: string[] = [];
  if (content.name) lines.push(content.name);
  if (content.headline) lines.push(content.headline);
  if (content.contactLine) lines.push(content.contactLine);
  lines.push('');
  if (content.summary) {
    lines.push('SUMMARY', content.summary, '');
  }
  if (content.experiences.length) {
    lines.push('EXPERIENCE');
    for (const e of content.experiences) {
      lines.push(`${e.title}, ${e.company}${e.dates ? ` (${e.dates})` : ''}`);
      for (const b of e.bullets) lines.push(`- ${b}`);
      lines.push('');
    }
  }
  if (content.education.length) {
    lines.push('EDUCATION', ...content.education, '');
  }
  if (content.skills.length) {
    lines.push('SKILLS', content.skills.join(', '));
  }
  return lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Render as Markdown for download. */
export function renderMarkdown(content: ResumeContent): string {
  const out: string[] = [];
  if (content.name) out.push(`# ${content.name}`);
  if (content.headline) out.push(`**${content.headline}**`);
  if (content.contactLine) out.push(content.contactLine);
  if (content.summary) out.push('\n## Summary', content.summary);
  if (content.experiences.length) {
    out.push('\n## Experience');
    for (const e of content.experiences) {
      out.push(`\n### ${e.title} — ${e.company}${e.dates ? `  \n*${e.dates}*` : ''}`);
      for (const b of e.bullets) out.push(`- ${b}`);
    }
  }
  if (content.education.length) {
    out.push('\n## Education');
    for (const ed of content.education) out.push(`- ${ed}`);
  }
  if (content.skills.length) out.push('\n## Skills', content.skills.join(', '));
  return out.join('\n');
}

/**
 * One-time data migrations for the v4 schema bump. The résumé editor moved from
 * the flattened `ResumeContent` to the structured `ResumeDocument`, so legacy
 * stored shapes are converted here. These preserve the user's *text*; the
 * recovered *structure* is approximate (the whole formatted date string lands in
 * `startDate`, flat education lines become the `school`) and is editable
 * afterward in the now-structured editor.
 */

import { emptyResumeDocument, uid } from '@/lib/domain/factories';
import type { ResumeContent, ResumeDocument } from '@/lib/domain/types';

const isUrl = (s: string): boolean => /^(https?:\/\/|www\.)/i.test(s) || (s.includes('.') && !s.includes(' ') && !s.includes('@'));

/** Convert a legacy hand-edited `ResumeContent` overlay snapshot to a document. */
export function overlayContentToDocument(ec: ResumeContent): ResumeDocument {
  const parts = (ec.contactLine ?? '')
    .split('•')
    .map((s) => s.trim())
    .filter(Boolean);
  const links = parts.filter(isUrl).map((url) => ({ label: '', url }));
  const rest = parts.filter((p) => !isUrl(p));
  const email = rest.find((p) => p.includes('@')) ?? '';
  const [phone = '', ...locParts] = rest.filter((p) => p !== email);
  return {
    contact: { fullName: ec.name ?? '', email, phone, location: locParts.join(' '), headline: ec.headline ?? '' },
    links,
    summary: ec.summary ?? '',
    work: (ec.experiences ?? []).map((e) => ({
      id: e.id || uid('w'),
      company: e.company ?? '',
      title: e.title ?? '',
      location: e.location ?? '',
      startDate: e.dates ?? '',
      endDate: null,
      bullets: [...(e.bullets ?? [])],
    })),
    education: (ec.education ?? []).map((line) => ({
      id: uid('e'),
      school: line,
      degree: '',
      field: '',
      startDate: '',
      endDate: null,
      notes: '',
    })),
    skills: [...(ec.skills ?? [])],
    eeo: { workAuthorization: '', requiresSponsorship: '' },
  };
}

/** Fill out a legacy `ResumeMaster` ({ name, summary, sections }) into a document. */
export function legacyMasterToDocument(summary: unknown): ResumeDocument {
  return { ...emptyResumeDocument(), summary: typeof summary === 'string' ? summary : '' };
}

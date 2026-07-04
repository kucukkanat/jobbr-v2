/** Factory defaults for new domain entities — single place for empty shapes. */

import type {
  Application,
  Education,
  ID,
  MockConfig,
  ResumeDocument,
  ResumeMaster,
  ResumeOverlay,
  Stage,
  Story,
  WorkExperience,
} from './types';

export const nowIso = (): string => new Date().toISOString();

/** A short, dependency-free unique id for in-document sub-records (bullets, diffs). */
export function uid(prefix = ''): string {
  const rand = Math.random().toString(36).slice(2, 8);
  const time = Date.now().toString(36);
  return `${prefix}${time}${rand}`;
}

/** A blank structured résumé — the shared core of masters and overlays. */
export function emptyResumeDocument(): ResumeDocument {
  return {
    contact: { fullName: '', email: '', phone: '', location: '', headline: '' },
    links: [],
    summary: '',
    work: [],
    education: [],
    skills: [],
    eeo: { workAuthorization: '', requiresSponsorship: '' },
  };
}

/**
 * Whether a résumé document is empty enough that scoring it would be
 * meaningless — no name, no roles, no skills. Shared by the fit-scoring guards
 * (side panel and floating pill) so an empty résumé never reaches the model,
 * where it would score a misleading 0.
 */
export function documentIsEmpty(d: ResumeDocument): boolean {
  return !d.contact.fullName.trim() && d.work.length === 0 && d.skills.length === 0;
}

/** A blank work-experience row, keyed for stable editing/diffing. */
export const blankWork = (): WorkExperience => ({
  id: uid('w'),
  company: '',
  title: '',
  location: '',
  startDate: '',
  endDate: null,
  bullets: [],
});

/** A blank education row. */
export const blankEdu = (): Education => ({ id: uid('e'), school: '', degree: '', field: '', startDate: '', endDate: null, notes: '' });

/**
 * Deep-copy *only* the résumé-document core out of any superset (ResumeMaster,
 * ResumeOverlay snapshot, …), dropping stray fields like `id`/`name`. The
 * canonical way to snapshot a document for a master copy or an overlay's edited
 * snapshot.
 */
export function pickDocument(src: ResumeDocument): ResumeDocument {
  return {
    contact: { ...src.contact },
    links: src.links.map((l) => ({ ...l })),
    summary: src.summary,
    work: src.work.map((w) => ({ ...w, bullets: [...w.bullets] })),
    education: src.education.map((e) => ({ ...e })),
    skills: [...src.skills],
    eeo: { ...src.eeo },
  };
}

/** A new named, standalone résumé (optionally seeded from an existing document). */
export function newResumeMaster(name = 'Untitled résumé', seed?: ResumeDocument): Omit<ResumeMaster, 'id'> {
  return { ...(seed ? pickDocument(seed) : emptyResumeDocument()), name, updatedAt: nowIso() };
}

export function newApplication(partial: Partial<Application> = {}): Omit<Application, 'id'> {
  const ts = nowIso();
  return {
    company: '',
    role: '',
    sourceUrl: '',
    stage: 'saved',
    jdSnapshotId: null,
    resumeOverlayId: null,
    coverLetterId: null,
    contacts: [],
    notes: '',
    salary: '',
    location: '',
    nextActionAt: null,
    nextActionNote: '',
    createdAt: ts,
    updatedAt: ts,
    ...partial,
  };
}

export function newResumeOverlay(applicationId: ID, partial: Partial<ResumeOverlay> = {}): ResumeOverlay {
  const ts = nowIso();
  return {
    applicationId,
    name: 'Application résumé',
    masterId: 0,
    diffs: [],
    emphasizedKeywords: [],
    editedDocument: null,
    createdAt: ts,
    updatedAt: ts,
    ...partial,
  };
}

export function newStory(partial: Partial<Story> = {}): Omit<Story, 'id'> {
  return {
    title: '',
    situation: '',
    task: '',
    action: '',
    result: '',
    tags: [],
    linkedRoles: [],
    createdAt: nowIso(),
    ...partial,
  };
}

export function defaultMockConfig(partial: Partial<MockConfig> = {}): MockConfig {
  return { role: '', seniority: 'Mid', company: '', style: 'neutral', focus: 'mixed', ...partial };
}

export const STAGE_LABELS: Record<Stage, string> = {
  saved: 'Saved',
  applied: 'Applied',
  screening: 'Screening',
  interview: 'Interview',
  offer: 'Offer',
  closed: 'Closed',
};

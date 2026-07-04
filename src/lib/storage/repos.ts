/**
 * Repositories — typed CRUD over the Dexie tables with domain-aware helpers.
 * Thin on purpose; business logic that spans entities lives in services.
 */

import { db } from './db';
import { configStore } from './store';
import { newResumeMaster, nowIso } from '@/lib/domain/factories';
import type {
  Application,
  CompatibilityReport,
  CoverLetter,
  ID,
  InterviewBrief,
  JDSnapshot,
  MockSession,
  ResumeDocument,
  ResumeMaster,
  ResumeOverlay,
  Stage,
  Story,
  VoiceProfile,
} from '@/lib/domain/types';

// --- Applications ------------------------------------------------------------

export const applicationRepo = {
  list: () => db().applications.orderBy('updatedAt').reverse().toArray(),
  byStage: (stage: Stage) => db().applications.where('stage').equals(stage).toArray(),
  get: (id: ID) => db().applications.get(id),
  async create(app: Omit<Application, 'id'>): Promise<ID> {
    return (await db().applications.add(app as Application)) as ID;
  },
  async update(id: ID, patch: Partial<Application>): Promise<void> {
    await db().applications.update(id, { ...patch, updatedAt: nowIso() });
  },
  async setStage(id: ID, stage: Stage): Promise<void> {
    await db().applications.update(id, { stage, updatedAt: nowIso() });
  },
  async remove(id: ID): Promise<void> {
    const d = db();
    await d.transaction(
      'rw',
      [d.applications, d.jdSnapshots, d.resumeOverlays, d.coverLetters, d.interviewBriefs, d.mockSessions],
      async () => {
        await d.applications.delete(id);
        await d.jdSnapshots.where('applicationId').equals(id).delete();
        await d.resumeOverlays.where('applicationId').equals(id).delete();
        await d.coverLetters.where('applicationId').equals(id).delete();
        await d.interviewBriefs.where('applicationId').equals(id).delete();
        await d.mockSessions.where('applicationId').equals(id).delete();
      },
    );
  },
};

// --- Stories -----------------------------------------------------------------

export const storyRepo = {
  list: () => db().stories.orderBy('createdAt').reverse().toArray(),
  get: (id: ID) => db().stories.get(id),
  create: (s: Omit<Story, 'id'>) => db().stories.add(s as Story),
  update: (id: ID, patch: Partial<Story>) => db().stories.update(id, patch),
  remove: (id: ID) => db().stories.delete(id),
  byTag: (tag: string) => db().stories.where('tags').equals(tag).toArray(),
};

// --- Résumé masters / overlays ----------------------------------------------

export const resumeRepo = {
  // Named, standalone résumés — the Résumés manager (newest-edited first).
  listMasters: () => db().resumeMasters.orderBy('updatedAt').reverse().toArray(),
  getMaster: (id: ID) => db().resumeMasters.get(id),
  async createMaster(name?: string, seed?: ResumeDocument): Promise<ID> {
    return (await db().resumeMasters.add(newResumeMaster(name, seed) as ResumeMaster)) as ID;
  },
  updateMaster: (id: ID, patch: Partial<ResumeMaster>) => db().resumeMasters.update(id, { ...patch, updatedAt: nowIso() }),
  async duplicateMaster(id: ID): Promise<ID | undefined> {
    const m = await db().resumeMasters.get(id);
    if (!m) return undefined;
    return (await db().resumeMasters.add(newResumeMaster(`${m.name} (copy)`, m) as ResumeMaster)) as ID;
  },
  async removeMaster(id: ID): Promise<void> {
    await db().resumeMasters.delete(id);
    // Don't leave the "default résumé" pointer dangling at a deleted row.
    const ui = await configStore.getUi();
    if (ui.defaultResumeId === id) await configStore.setUi({ ...ui, defaultResumeId: undefined });
  },
  /** The résumé used by picker-less surfaces: the pinned default if it still
   *  exists, else the most-recently-edited résumé (listMasters is recency-sorted). */
  async getDefault(): Promise<ResumeMaster | undefined> {
    const [ui, masters] = await Promise.all([configStore.getUi(), db().resumeMasters.orderBy('updatedAt').reverse().toArray()]);
    const pinned = ui.defaultResumeId != null ? masters.find((m) => m.id === ui.defaultResumeId) : undefined;
    return pinned ?? masters[0];
  },
  /** Pin (or, with null, unpin) the default résumé. */
  async setDefault(id: ID | null): Promise<void> {
    const ui = await configStore.getUi();
    await configStore.setUi({ ...ui, defaultResumeId: id ?? undefined });
  },
  // Per-application tailoring overlay.
  overlayFor: (applicationId: ID) => db().resumeOverlays.where('applicationId').equals(applicationId).first(),
  getOverlay: (id: ID) => db().resumeOverlays.get(id),
  async upsertOverlay(o: ResumeOverlay): Promise<ID> {
    return (await db().resumeOverlays.put({ ...o, updatedAt: nowIso() })) as ID;
  },
};

// --- Cover letters / voice ---------------------------------------------------

export const coverLetterRepo = {
  forApplication: (applicationId: ID) => db().coverLetters.where('applicationId').equals(applicationId).first(),
  get: (id: ID) => db().coverLetters.get(id),
  upsert: (c: CoverLetter) => db().coverLetters.put({ ...c, updatedAt: nowIso() }),
};

export const voiceRepo = {
  list: () => db().voiceProfiles.toArray(),
  get: (id: ID) => db().voiceProfiles.get(id),
  create: (v: VoiceProfile) => db().voiceProfiles.add(v),
  remove: (id: ID) => db().voiceProfiles.delete(id),
};

// --- JD snapshots ------------------------------------------------------------

export const jdRepo = {
  forApplication: (applicationId: ID) => db().jdSnapshots.where('applicationId').equals(applicationId).first(),
  get: (id: ID) => db().jdSnapshots.get(id),
  async create(j: Omit<JDSnapshot, 'id'>): Promise<ID> {
    return (await db().jdSnapshots.add(j as JDSnapshot)) as ID;
  },
};

// --- Interview prep ----------------------------------------------------------

export const briefRepo = {
  forApplication: (applicationId: ID) => db().interviewBriefs.where('applicationId').equals(applicationId).first(),
  get: (id: ID) => db().interviewBriefs.get(id),
  create: (b: Omit<InterviewBrief, 'id'>) => db().interviewBriefs.add(b as InterviewBrief),
  remove: (id: ID) => db().interviewBriefs.delete(id),
};

export const mockRepo = {
  list: () => db().mockSessions.orderBy('createdAt').reverse().toArray(),
  countForApplication: (applicationId: ID) => db().mockSessions.where('applicationId').equals(applicationId).count(),
  get: (id: ID) => db().mockSessions.get(id),
  create: (m: Omit<MockSession, 'id'>) => db().mockSessions.add(m as MockSession),
  update: (id: ID, patch: Partial<MockSession>) => db().mockSessions.update(id, patch),
  remove: (id: ID) => db().mockSessions.delete(id),
};

export const compatibilityRepo = {
  forApplication: (applicationId: ID) => db().compatibilityReports.where('applicationId').equals(applicationId).reverse().first(),
  /** Replace any prior report for this application with the new one. */
  async upsert(report: Omit<CompatibilityReport, 'id'>): Promise<ID> {
    const d = db();
    return d.transaction('rw', d.compatibilityReports, async () => {
      await d.compatibilityReports.where('applicationId').equals(report.applicationId).delete();
      return (await d.compatibilityReports.add(report as CompatibilityReport)) as ID;
    });
  },
};

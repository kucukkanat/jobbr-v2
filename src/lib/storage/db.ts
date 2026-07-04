/**
 * Dexie schema (PRD §6). Domain entities only — secrets and small config live
 * in chrome.storage.local (vault.ts / store.ts).
 */

import Dexie, { type EntityTable } from 'dexie';
import { legacyMasterToDocument, overlayContentToDocument } from './migrations';
import type {
  Application,
  CompatibilityReport,
  CoverLetter,
  Education, // re-exported types live in domain; not all are tables
  InterviewBrief,
  JDSnapshot,
  MockSession,
  ResumeContent,
  ResumeMaster,
  ResumeOverlay,
  Story,
  VoiceProfile,
} from '@/lib/domain/types';

// Silence "unused" for the type-only import kept for documentation parity.
export type _Education = Education;

export class CopilotDB extends Dexie {
  stories!: EntityTable<Story, 'id'>;
  resumeMasters!: EntityTable<ResumeMaster, 'id'>;
  resumeOverlays!: EntityTable<ResumeOverlay, 'id'>;
  coverLetters!: EntityTable<CoverLetter, 'id'>;
  voiceProfiles!: EntityTable<VoiceProfile, 'id'>;
  applications!: EntityTable<Application, 'id'>;
  jdSnapshots!: EntityTable<JDSnapshot, 'id'>;
  interviewBriefs!: EntityTable<InterviewBrief, 'id'>;
  mockSessions!: EntityTable<MockSession, 'id'>;
  compatibilityReports!: EntityTable<CompatibilityReport, 'id'>;

  constructor(name = 'job-seeker-copilot') {
    super(name);
    this.version(1).stores({
      profile: '++id',
      stories: '++id, *tags',
      resumeMasters: '++id',
      resumeOverlays: '++id, applicationId',
      coverLetters: '++id, applicationId',
      voiceProfiles: '++id',
      applications: '++id, stage, company, updatedAt',
      jdSnapshots: '++id, applicationId',
      interviewBriefs: '++id, applicationId',
      mockSessions: '++id, applicationId',
    });
    // v2 adds compatibility reports (PRD §8 / HR-fit frameworks).
    this.version(2).stores({
      compatibilityReports: '++id, applicationId',
    });
    // v3 indexes stories.createdAt so storyRepo.list() can orderBy('createdAt').
    this.version(3).stores({
      stories: '++id, createdAt, *tags',
    });
    // v4 unifies résumé editing on the structured ResumeDocument: index master
    // recency for the Résumés manager, and convert legacy overlay/master shapes
    // (the editor no longer uses the flattened ResumeContent) — see migrations.ts.
    this.version(4)
      .stores({ resumeMasters: '++id, updatedAt' })
      .upgrade(async (tx) => {
        await tx
          .table('resumeOverlays')
          .toCollection()
          .modify((o: unknown) => {
            const rec = o as { editedContent?: ResumeContent | null; editedDocument?: unknown };
            rec.editedDocument = rec.editedContent ? overlayContentToDocument(rec.editedContent) : null;
            delete rec.editedContent;
          });
        await tx
          .table('resumeMasters')
          .toCollection()
          .modify((m: unknown) => {
            const rec = m as { sections?: unknown; summary?: unknown; name?: unknown };
            const doc = legacyMasterToDocument(rec.summary);
            delete rec.sections;
            Object.assign(rec, doc, { name: typeof rec.name === 'string' && rec.name ? rec.name : 'Untitled résumé' });
          });
      });
    // v5 adds an editable per-application résumé label used for display/export.
    this.version(5).upgrade(async (tx) => {
      await tx
        .table('resumeOverlays')
        .toCollection()
        .modify((o: unknown) => {
          const rec = o as { name?: unknown };
          if (typeof rec.name !== 'string' || !rec.name.trim()) rec.name = 'Application résumé';
        });
    });
    // v6 drops the standalone Profile: résumés are now the single source of truth,
    // and voluntary-disclosure (EEO) answers ride along with each résumé.
    this.version(6).stores({ profile: null });
  }
}

let _db: CopilotDB | null = null;

/** Lazy singleton so importing this module doesn't open IDB at import time. */
export function db(): CopilotDB {
  if (!_db) _db = new CopilotDB();
  return _db;
}

/** Test helper: swap in a fresh DB instance (e.g. unique name per test). */
export function __setDb(instance: CopilotDB | null): void {
  _db = instance;
}

/**
 * Backup service — gather all Dexie data + non-secret config into one payload,
 * encrypt it (crypto.ts), and restore it. The BYOK key is intentionally NOT
 * included (PRD §9 key hygiene: never exported in plaintext alongside data).
 */

import { db } from './db';
import { configStore } from './store';
import { encryptBundle, decryptBundle, type EncryptedBundle } from './crypto';
import type { ProviderConfig } from '@/lib/ai/providers';
import type { PromptTemplate } from '@/lib/ai/prompts';
import type { AiTask } from '@/lib/ai/tasks';
import type { UiSettings } from './store';
import type {
  Application,
  CompatibilityReport,
  CoverLetter,
  InterviewBrief,
  JDSnapshot,
  MockSession,
  ResumeMaster,
  ResumeOverlay,
  Story,
  VoiceProfile,
} from '@/lib/domain/types';

export interface BackupPayload {
  exportedAt: string;
  appVersion: string;
  data: {
    stories: Story[];
    resumeMasters: ResumeMaster[];
    resumeOverlays: ResumeOverlay[];
    coverLetters: CoverLetter[];
    voiceProfiles: VoiceProfile[];
    applications: Application[];
    jdSnapshots: JDSnapshot[];
    interviewBriefs: InterviewBrief[];
    mockSessions: MockSession[];
    compatibilityReports: CompatibilityReport[];
  };
  config: {
    provider: ProviderConfig;
    templates: Record<AiTask, PromptTemplate>;
    ui: UiSettings;
  };
}

export async function gatherBackup(appVersion: string): Promise<BackupPayload> {
  const d = db();
  const [
    stories,
    resumeMasters,
    resumeOverlays,
    coverLetters,
    voiceProfiles,
    applications,
    jdSnapshots,
    interviewBriefs,
    mockSessions,
    compatibilityReports,
  ] = await Promise.all([
    d.stories.toArray(),
    d.resumeMasters.toArray(),
    d.resumeOverlays.toArray(),
    d.coverLetters.toArray(),
    d.voiceProfiles.toArray(),
    d.applications.toArray(),
    d.jdSnapshots.toArray(),
    d.interviewBriefs.toArray(),
    d.mockSessions.toArray(),
    d.compatibilityReports.toArray(),
  ]);
  const [provider, templates, ui] = await Promise.all([configStore.getProvider(), configStore.getTemplates(), configStore.getUi()]);
  return {
    exportedAt: new Date().toISOString(),
    appVersion,
    data: {
      stories,
      resumeMasters,
      resumeOverlays,
      coverLetters,
      voiceProfiles,
      applications,
      jdSnapshots,
      interviewBriefs,
      mockSessions,
      compatibilityReports,
    },
    config: { provider, templates, ui },
  };
}

export async function exportEncrypted(appVersion: string, passphrase: string): Promise<EncryptedBundle> {
  return encryptBundle(await gatherBackup(appVersion), passphrase);
}

/** Restore a bundle. Replaces all existing data (destructive — caller confirms). */
export async function importEncrypted(bundle: EncryptedBundle, passphrase: string): Promise<void> {
  const payload = await decryptBundle<BackupPayload>(bundle, passphrase);
  await restorePayload(payload);
}

export async function restorePayload(payload: BackupPayload): Promise<void> {
  const d = db();
  const tables = [
    d.stories,
    d.resumeMasters,
    d.resumeOverlays,
    d.coverLetters,
    d.voiceProfiles,
    d.applications,
    d.jdSnapshots,
    d.interviewBriefs,
    d.mockSessions,
    d.compatibilityReports,
  ];
  await d.transaction('rw', tables, async () => {
    for (const t of tables) await t.clear();
    const x = payload.data;
    await d.stories.bulkAdd(x.stories);
    await d.resumeMasters.bulkAdd(x.resumeMasters);
    await d.resumeOverlays.bulkAdd(x.resumeOverlays);
    await d.coverLetters.bulkAdd(x.coverLetters);
    await d.voiceProfiles.bulkAdd(x.voiceProfiles);
    await d.applications.bulkAdd(x.applications);
    await d.jdSnapshots.bulkAdd(x.jdSnapshots);
    await d.interviewBriefs.bulkAdd(x.interviewBriefs);
    await d.mockSessions.bulkAdd(x.mockSessions);
    await d.compatibilityReports.bulkAdd(x.compatibilityReports ?? []);
  });
  await Promise.all([
    configStore.setProvider(payload.config.provider),
    configStore.setTemplates(payload.config.templates),
    configStore.setUi(payload.config.ui),
  ]);
}

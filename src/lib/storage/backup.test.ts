import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { CopilotDB, __setDb } from './db';
import { applicationRepo, storyRepo, resumeRepo } from './repos';
import { gatherBackup, restorePayload, exportEncrypted, importEncrypted } from './backup';
import { newApplication, newStory } from '@/lib/domain/factories';

let counter = 0;
beforeEach(() => __setDb(new CopilotDB(`backup-db-${counter++}`)));
afterEach(() => __setDb(null));

async function seed() {
  await resumeRepo.createMaster('Grace Hopper — résumé');
  await applicationRepo.create(newApplication({ company: 'Navy', role: 'Engineer', stage: 'applied' }));
  await storyRepo.create(newStory({ title: 'Found the bug', tags: ['debugging'] }));
}

describe('backup', () => {
  it('gathers all data but never the API key', async () => {
    await seed();
    const payload = await gatherBackup('0.1.0');
    expect(payload.data.resumeMasters[0]?.name).toBe('Grace Hopper — résumé');
    expect(payload.data.applications).toHaveLength(1);
    expect(JSON.stringify(payload)).not.toContain('vault.apiKey');
  });

  it('restores a payload, replacing existing data', async () => {
    await seed();
    const payload = await gatherBackup('0.1.0');

    // Mutate live DB, then restore the snapshot.
    await applicationRepo.create(newApplication({ company: 'Extra' }));
    expect(await applicationRepo.list()).toHaveLength(2);

    await restorePayload(payload);
    const apps = await applicationRepo.list();
    expect(apps).toHaveLength(1);
    expect(apps[0]?.company).toBe('Navy');
  });

  it('encrypts and re-imports end to end', async () => {
    await seed();
    const bundle = await exportEncrypted('0.1.0', 'my-passphrase');

    // Wipe everything.
    await restorePayload({
      exportedAt: '',
      appVersion: '',
      data: {
        stories: [],
        resumeMasters: [],
        resumeOverlays: [],
        coverLetters: [],
        voiceProfiles: [],
        applications: [],
        jdSnapshots: [],
        interviewBriefs: [],
        mockSessions: [],
        compatibilityReports: [],
      },
      config: (await gatherBackup('0.1.0')).config,
    });
    expect(await applicationRepo.list()).toHaveLength(0);

    await importEncrypted(bundle, 'my-passphrase');
    expect(await applicationRepo.list()).toHaveLength(1);
    expect((await resumeRepo.listMasters())[0]?.name).toBe('Grace Hopper — résumé');
  });
});

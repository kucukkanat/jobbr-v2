import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Dexie from 'dexie';
import { CopilotDB, __setDb } from './db';
import { applicationRepo, storyRepo, jdRepo, resumeRepo } from './repos';
import { emptyResumeDocument, newApplication, newResumeOverlay, newStory } from '@/lib/domain/factories';
import { configStore } from './store';
import type { ResumeDocument } from '@/lib/domain/types';

let counter = 0;

// `updatedAt` is millisecond-precision; space writes apart so recency ordering
// is deterministic in tests (real usage is seconds apart).
const tick = () => new Promise<void>((r) => setTimeout(r, 5));

beforeEach(async () => {
  // Fresh, uniquely-named DB per test so fake-indexeddb stays isolated, and a
  // clean config store so the "default résumé" pointer doesn't leak across tests.
  await chrome.storage.local.clear();
  __setDb(new CopilotDB(`test-db-${counter++}`));
});

afterEach(async () => {
  __setDb(null);
});

describe('resumeRepo default résumé', () => {
  it('falls back to the most-recently-edited résumé when none is pinned', async () => {
    const id1 = await resumeRepo.createMaster('CV A');
    await tick();
    const id2 = await resumeRepo.createMaster('CV B');
    expect((await resumeRepo.getDefault())?.id).toBe(id2); // newest edited

    await resumeRepo.setDefault(id1);
    expect((await resumeRepo.getDefault())?.id).toBe(id1); // pinned choice wins
  });

  it('clears the pin when the pinned résumé is deleted', async () => {
    const id = await resumeRepo.createMaster('Only CV');
    await resumeRepo.setDefault(id);
    await resumeRepo.removeMaster(id);
    expect((await configStore.getUi()).defaultResumeId).toBeUndefined();
    expect(await resumeRepo.getDefault()).toBeUndefined();
  });
});

describe('applicationRepo', () => {
  it('creates, lists (newest first), updates stage', async () => {
    const id1 = await applicationRepo.create(newApplication({ company: 'Acme', role: 'Eng' }));
    const id2 = await applicationRepo.create(newApplication({ company: 'Globex', role: 'PM' }));
    const all = await applicationRepo.list();
    expect(all).toHaveLength(2);
    // newest updatedAt first — id2 was created last
    expect(all[0]?.id).toBe(id2);

    await applicationRepo.setStage(id1, 'interview');
    const byStage = await applicationRepo.byStage('interview');
    expect(byStage.map((a) => a.id)).toContain(id1);
  });

  it('cascades deletes to linked snapshots', async () => {
    const appId = await applicationRepo.create(newApplication({ company: 'Acme' }));
    await jdRepo.create({
      applicationId: appId,
      company: 'Acme',
      title: 'Eng',
      location: 'Remote',
      text: 'JD body',
      sourceUrl: 'https://x',
      capturedAt: new Date().toISOString(),
    });
    expect(await jdRepo.forApplication(appId)).toBeTruthy();

    await applicationRepo.remove(appId);
    expect(await applicationRepo.get(appId)).toBeUndefined();
    expect(await jdRepo.forApplication(appId)).toBeUndefined();
  });
});

describe('resumeRepo overlays', () => {
  it('round-trips an overlay, persisting a hand-edited document snapshot', async () => {
    const appId = await applicationRepo.create(newApplication({ company: 'Acme' }));
    const editedDocument: ResumeDocument = {
      contact: { fullName: 'Ada Lovelace', email: 'ada@x.com', phone: '', location: '', headline: 'Engineer' },
      links: [],
      summary: 'Edited by hand.',
      work: [{ id: 'w1', company: 'Acme', title: 'Eng', location: '', startDate: '2020', endDate: null, bullets: ['Did a thing'] }],
      education: [],
      skills: ['TS'],
      eeo: { workAuthorization: '', requiresSponsorship: '' },
    };
    const overlayId = await resumeRepo.upsertOverlay(newResumeOverlay(appId, { editedDocument }));

    const got = await resumeRepo.getOverlay(overlayId);
    expect(got?.editedDocument?.summary).toBe('Edited by hand.');
    expect(got?.editedDocument?.work[0]?.bullets).toEqual(['Did a thing']);
  });

  it('defaults editedDocument to null when not hand-edited', async () => {
    const appId = await applicationRepo.create(newApplication({ company: 'Globex' }));
    const overlayId = await resumeRepo.upsertOverlay(newResumeOverlay(appId));
    const overlay = await resumeRepo.getOverlay(overlayId);
    expect(overlay?.editedDocument).toBeNull();
    expect(overlay?.name).toBe('Application résumé');
  });

  it('round-trips an editable overlay name', async () => {
    const appId = await applicationRepo.create(newApplication({ company: 'Acme' }));
    const overlayId = await resumeRepo.upsertOverlay(newResumeOverlay(appId, { name: 'Acme backend résumé' }));
    expect((await resumeRepo.getOverlay(overlayId))?.name).toBe('Acme backend résumé');
  });
});

describe('resumeRepo masters', () => {
  it('creates, lists newest-first, updates, duplicates, and removes', async () => {
    const id1 = await resumeRepo.createMaster('CV A');
    await tick();
    const id2 = await resumeRepo.createMaster('CV B');

    expect((await resumeRepo.listMasters()).map((m) => m.id)).toEqual([id2, id1]);

    await tick();
    await resumeRepo.updateMaster(id1, { summary: 'Hello' });
    expect((await resumeRepo.getMaster(id1))?.summary).toBe('Hello');
    // id1 is now the most-recently updated → first in the list
    expect((await resumeRepo.listMasters())[0]?.id).toBe(id1);

    const dupId = await resumeRepo.duplicateMaster(id1);
    expect(dupId).toBeTypeOf('number');
    const dup = await resumeRepo.getMaster(dupId as number);
    expect(dup?.name).toBe('CV A (copy)');
    expect(dup?.summary).toBe('Hello');

    await resumeRepo.removeMaster(id2);
    expect(await resumeRepo.getMaster(id2)).toBeUndefined();
  });

  it('seeds a master from a document, keeping résumé fields (incl. EEO) and dropping stray keys', async () => {
    const doc = emptyResumeDocument();
    doc.contact.fullName = 'Ada';
    doc.work = [{ id: 'w1', company: 'Acme', title: 'Eng', location: '', startDate: '2020', endDate: null, bullets: ['b'] }];
    doc.eeo = { workAuthorization: 'EU', requiresSponsorship: 'no' };
    const id = await resumeRepo.createMaster('From doc', { ...doc, id: 999 } as ResumeDocument & { id: number });
    const m = await resumeRepo.getMaster(id);
    expect(m?.contact.fullName).toBe('Ada');
    expect(m?.work[0]?.bullets).toEqual(['b']);
    expect(m?.eeo.workAuthorization).toBe('EU');
    // The stray `id` on the seed must not carry into the new row's identity.
    expect(m?.id).toBe(id);
  });

  it('duplicateMaster returns undefined for a missing id', async () => {
    expect(await resumeRepo.duplicateMaster(9999)).toBeUndefined();
  });
});

describe('v4 migration', () => {
  it('converts a legacy editedContent snapshot and a legacy master to the structured shape', async () => {
    const name = `migrate-db-${counter++}`;
    // Build the DB at the pre-v4 schema and seed legacy-shaped rows.
    const legacy = new Dexie(name);
    legacy.version(1).stores({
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
    legacy.version(2).stores({ compatibilityReports: '++id, applicationId' });
    legacy.version(3).stores({ stories: '++id, createdAt, *tags' });
    await legacy.open();
    const overlayId = (await legacy.table('resumeOverlays').add({
      applicationId: 1,
      masterId: 0,
      diffs: [],
      emphasizedKeywords: [],
      editedContent: {
        name: 'Ada',
        headline: 'Engineer',
        contactLine: 'ada@x.com  •  555  •  London  •  https://gh.com/ada',
        summary: 'Hi',
        experiences: [{ id: 'w1', title: 'Eng', company: 'Acme', location: '', dates: '2020 – Present', bullets: ['b1'] }],
        education: ['BSc CS, MIT'],
        skills: ['TS'],
      },
      createdAt: 'x',
      updatedAt: 'x',
    })) as number;
    const masterId = (await legacy.table('resumeMasters').add({
      name: 'My CV',
      summary: 'Old summary',
      sections: [{ experienceId: 'w1', bullets: ['x'] }],
      updatedAt: 'x',
    })) as number;
    legacy.close();

    // Reopen at v4 (CopilotDB declares it) → triggers the upgrade.
    __setDb(new CopilotDB(name));

    const overlay = await resumeRepo.getOverlay(overlayId);
    expect(overlay?.name).toBe('Application résumé');
    expect(overlay?.editedDocument?.contact).toMatchObject({ fullName: 'Ada', email: 'ada@x.com', location: 'London' });
    expect(overlay?.editedDocument?.links[0]?.url).toBe('https://gh.com/ada');
    expect(overlay?.editedDocument?.work[0]?.startDate).toBe('2020 – Present');
    expect(overlay?.editedDocument?.education[0]?.school).toBe('BSc CS, MIT');
    expect((overlay as unknown as Record<string, unknown>).editedContent).toBeUndefined();

    const master = await resumeRepo.getMaster(masterId);
    expect(master?.name).toBe('My CV');
    expect(master?.summary).toBe('Old summary');
    expect(master?.contact.fullName).toBe('');
    expect((master as unknown as Record<string, unknown>).sections).toBeUndefined();
  });
});

describe('storyRepo', () => {
  it('creates and queries by tag (multiEntry index)', async () => {
    await storyRepo.create(newStory({ title: 'Scaled API', tags: ['backend', 'scaling'] }));
    await storyRepo.create(newStory({ title: 'Led migration', tags: ['leadership'] }));
    const backend = await storyRepo.byTag('backend');
    expect(backend).toHaveLength(1);
    expect(backend[0]?.title).toBe('Scaled API');
  });
});

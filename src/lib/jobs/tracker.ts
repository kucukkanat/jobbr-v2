/**
 * Tracker persistence helpers shared by UI surfaces and background/content flows.
 * URL identity intentionally ignores fragments; those usually represent scroll
 * state, not a distinct job ad.
 */

import { applicationRepo, jdRepo } from '@/lib/storage/repos';
import { newApplication } from '@/lib/domain/factories';
import type { CapturedPosting } from '@/lib/content/capture';
import type { Application, ID, Stage } from '@/lib/domain/types';

export function normalizeSourceUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const url = new URL(trimmed);
    url.hash = '';
    return url.toString().replace(/\/$/, '');
  } catch {
    return trimmed.replace(/#.*$/, '').replace(/\/$/, '');
  }
}

export async function findApplicationBySourceUrl(sourceUrl: string): Promise<Application | undefined> {
  const target = normalizeSourceUrl(sourceUrl);
  if (!target) return undefined;
  const apps = await applicationRepo.list();
  return apps.find((app) => normalizeSourceUrl(app.sourceUrl) === target);
}

/** Create the application + immutable JD snapshot; returns the new app id. */
export async function persistPosting(posting: CapturedPosting, stage: Stage = 'saved'): Promise<ID> {
  const appId = await applicationRepo.create(
    newApplication({ company: posting.company, role: posting.title, location: posting.location, sourceUrl: posting.sourceUrl, stage }),
  );
  const jdId = await jdRepo.create({
    applicationId: appId,
    company: posting.company,
    title: posting.title,
    location: posting.location,
    text: posting.jdText,
    sourceUrl: posting.sourceUrl,
    capturedAt: new Date().toISOString(),
  });
  await applicationRepo.update(appId, { jdSnapshotId: jdId });
  return appId;
}

export interface AddPostingResult {
  appId: ID;
  posting: CapturedPosting;
  created: boolean;
}

export async function addOrFindPosting(posting: CapturedPosting, stage: Stage = 'saved'): Promise<AddPostingResult> {
  const existing = await findApplicationBySourceUrl(posting.sourceUrl);
  if (existing?.id != null) return { appId: existing.id, posting, created: false };
  return { appId: await persistPosting(posting, stage), posting, created: true };
}

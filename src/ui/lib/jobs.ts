/**
 * Add-job flow shared by the popup and the tracker: parse the active tab
 * (programmatically per-site, or refined with AI) and persist it to the tracker
 * as an application + an immutable JD snapshot.
 */

import { getActiveTab, sendToContent } from './tabs';
import { callWorker } from '@/lib/messaging/client';
import { addOrFindPosting, persistPosting } from '@/lib/jobs/tracker';
import { toCaptured, type CapturedPosting } from '@/lib/content/capture';
import type { ParsedJob } from '@/lib/parse/types';
import type { JobParseMode } from '@/lib/storage/store';
import type { ID } from '@/lib/domain/types';

const str = (v: unknown, fallback: string): string => (typeof v === 'string' && v.trim() ? v.trim() : fallback);

export { persistPosting };

/** Refine a programmatic parse with the AI JD parser (best-effort). */
export async function refineWithAi(job: ParsedJob, fallback: CapturedPosting): Promise<CapturedPosting> {
  if (!job.description.trim()) return fallback;
  try {
    const ai = await callWorker({ type: 'parseJD', scope: { jobDescription: job.description } });
    return {
      company: str(ai['company'], fallback.company),
      title: str(ai['title'], fallback.title),
      location: str(ai['location'], fallback.location),
      jdText: fallback.jdText || job.description,
      sourceUrl: fallback.sourceUrl,
    };
  } catch {
    return fallback;
  }
}

export interface AddJobResult {
  appId: ID;
  posting: CapturedPosting;
  created: boolean;
}

/** Parse the active tab and save it. Throws with a user-facing message on failure. */
export async function addJobFromActiveTab(mode: JobParseMode): Promise<AddJobResult> {
  const tab = await getActiveTab();
  if (tab?.id == null) throw new Error('No active tab to read.');
  const res = await sendToContent(tab.id, { type: 'copilot:parseJob' });
  if (!res.ok || res.type !== 'parseJob') throw new Error(res.ok ? 'Unexpected response from the page.' : res.error);
  let posting = toCaptured(res.job);
  if (mode === 'ai') posting = await refineWithAi(res.job, posting);
  if (!posting.title && !posting.company && !posting.jdText) throw new Error("Couldn't find a job posting on this page.");
  return addOrFindPosting(posting, 'saved');
}

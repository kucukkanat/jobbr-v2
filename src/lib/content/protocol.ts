/** Messages between the popup/side panel and the in-page content script. */

import type { CapturedPosting } from './capture';
import type { ParsedJob } from '@/lib/parse/types';
import type { AutofillReport } from '@/lib/autofill/engine';
import type { AutofillSource } from '@/lib/autofill/fields';
import type { ID } from '@/lib/domain/types';

export type ContentRequest =
  { type: 'copilot:detect' } | { type: 'copilot:autofill' } | { type: 'copilot:capture' } | { type: 'copilot:parseJob' };

export type ContentResponse =
  | { ok: true; type: 'detect'; fillable: number; posting: CapturedPosting }
  | { ok: true; type: 'autofill'; report: AutofillReport }
  | { ok: true; type: 'capture'; posting: CapturedPosting }
  | { ok: true; type: 'parseJob'; job: ParsedJob }
  | { ok: false; error: string };

/** Background-bound one-off message when a submission is auto-detected. */
export interface SubmitDetected {
  type: 'copilot:submitDetected';
  posting: CapturedPosting;
}

export interface PillResumeSource {
  id: `resume:${number}`;
  name: string;
}

export interface PillJobSummary {
  appId: ID;
  company: string;
  role: string;
  sourceUrl: string;
}

export interface PillState {
  enabled: boolean;
  sources: PillResumeSource[];
  trackedJob: PillJobSummary | null;
  compatibilityScore: number | null;
}

export type PillRequest =
  | { type: 'copilot:pill:getState'; sourceUrl: string }
  | { type: 'copilot:pill:addJob'; posting: CapturedPosting }
  | { type: 'copilot:pill:getAutofillSource'; sourceId: PillResumeSource['id'] }
  | { type: 'copilot:pill:checkCompatibility'; appId: ID; posting: CapturedPosting };

export type PillResponse =
  | { ok: true; type: 'pillState'; state: PillState }
  | { ok: true; type: 'pillAddJob'; appId: ID; created: boolean }
  | { ok: true; type: 'pillAutofillSource'; source: AutofillSource }
  | { ok: true; type: 'pillCompatibility'; appId: ID; score: number }
  | { ok: false; error: string };

export type RuntimeRequest = SubmitDetected | PillRequest;
export type RuntimeResponse = PillResponse | { ok: true };

export interface PendingCapture {
  posting: CapturedPosting;
  detectedAt: string;
}

export const PENDING_CAPTURE_KEY = 'pendingCapture';

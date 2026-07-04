/**
 * Messaging protocol (PRD §3 trust boundary).
 *
 * The worker is the AI gateway and the ONLY holder of the BYOK key. Clients
 * (UI surfaces + content scripts) send a semantic request carrying only
 * non-secret context (a variable scope, a form skeleton, …). The worker
 * attaches the key + provider config + templates, calls the provider, and
 * streams results back over a long-lived port (keeping the worker alive for
 * the duration of the fetch stream).
 *
 * Two response shapes:
 *  - one-shot:  result | error
 *  - streaming: chunk* then done | error
 */

import type { VarScope } from '@/lib/ai/prompts';
import type { ProviderId } from '@/lib/ai/providers';
import type { AiErrorShape } from '@/lib/ai/errors';
import type { Usage } from '@/lib/ai/client';
import type { TailoringResult, BriefResult, FeedbackResult, CompatibilityResult, MockTurnInput } from '@/lib/ai/service';
import type { SpendLedger } from '@/lib/ai/cost';
import type { ResumeDocument } from '@/lib/domain/types';

export const PORT_NAME = 'copilot';

/** Requests that stream tokens back incrementally. */
export type StreamingRequest =
  { type: 'coverLetter'; scope: VarScope } | { type: 'mockTurn'; scope: VarScope; transcript: MockTurnInput[] };

/** Requests that return a single result. */
export type OneShotRequest =
  | { type: 'validateKey'; key: string; provider: ProviderId; baseUrl: string }
  | { type: 'tailorResume'; scope: VarScope }
  | { type: 'generateBrief'; scope: VarScope }
  | { type: 'scoreAnswer'; scope: VarScope }
  | { type: 'checkCompatibility'; scope: VarScope }
  | { type: 'parseJD'; scope: VarScope }
  | { type: 'extractProfile'; scope: VarScope }
  | { type: 'mapFields'; scope: VarScope }
  | { type: 'getAutofillResume' } // content-script helper (no IDB access there)
  | { type: 'getSpend' }
  | { type: 'cancel' };

export type ClientRequest = StreamingRequest | OneShotRequest;

export type RequestType = ClientRequest['type'];

/** Map each one-shot request type to its result payload. */
export interface OneShotResults {
  validateKey: { ok: true; models?: string[] };
  tailorResume: TailoringResult;
  generateBrief: BriefResult;
  scoreAnswer: FeedbackResult;
  checkCompatibility: CompatibilityResult;
  parseJD: Record<string, unknown>;
  extractProfile: Record<string, unknown>;
  mapFields: Record<string, string>;
  getAutofillResume: ResumeDocument | null;
  getSpend: SpendLedger;
  cancel: { cancelled: true };
}

/** A request envelope carries a correlation id. */
export type Envelope<T extends ClientRequest = ClientRequest> = { id: string } & T;

export type WorkerMessage =
  | { id: string; kind: 'chunk'; text: string }
  | { id: string; kind: 'usage'; usage: Usage }
  | { id: string; kind: 'done'; text: string; usage: Usage | null }
  | { id: string; kind: 'result'; result: unknown }
  | { id: string; kind: 'error'; error: AiErrorShape };

export function isStreaming(req: ClientRequest): req is StreamingRequest {
  return req.type === 'coverLetter' || req.type === 'mockTurn';
}

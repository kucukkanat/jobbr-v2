/**
 * AI service layer — one function per AI task (PRD §7). Composes the client,
 * prompt engine, model routing, and JSON parsing. These are what the
 * background worker calls; they are pure w.r.t. storage (everything needed is
 * passed in) so they unit/e2e test cleanly.
 */

import { completeChat, streamChat, type ChatRequest, type StreamEvent, type Usage } from './client';
import { decodeBrief, decodeCompatibility, decodeFeedback, decodeStringMap, decodeTailoring, jsonRecord } from './decoders';
import { extractJson } from './json';
import { assembleMessages, type PromptTemplate, type VarScope } from './prompts';
import type { ProviderConfig } from './providers';
import { TASK_META, type AiTask } from './tasks';
import type { BriefQuestion, CompatibilityDimension, CompatibilityGap, ResumeDiff } from '@/lib/domain/types';

export interface AiContext {
  config: ProviderConfig;
  apiKey: string;
  templates: Record<AiTask, PromptTemplate>;
}

/** Resolve the model for a task: user override wins, else task default. */
export function modelForTask(config: ProviderConfig, task: AiTask): string {
  return config.modelOverrides[task] ?? TASK_META[task].defaultModel;
}

function requestFor(ctx: AiContext, task: AiTask, scope: VarScope, overrides: Partial<ChatRequest> = {}): ChatRequest {
  const tpl = ctx.templates[task];
  const { system, user } = assembleMessages(tpl, scope);
  return {
    model: modelForTask(ctx.config, task),
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    jsonMode: TASK_META[task].structured,
    ...overrides,
  };
}

// --- Structured tasks --------------------------------------------------------

export interface TailoringResult {
  diffs: ResumeDiff[];
  emphasizedKeywords: string[];
  usage: Usage | null;
}

export async function tailorResume(ctx: AiContext, scope: VarScope, signal?: AbortSignal): Promise<TailoringResult> {
  const { text, usage } = await completeChat(
    ctx.config,
    ctx.apiKey,
    requestFor(ctx, 'resumeTailoring', scope, { temperature: 0.4 }),
    {},
    signal,
  );
  const { diffs, emphasizedKeywords } = decodeTailoring(extractJson(text));
  return { diffs, emphasizedKeywords, usage };
}

export interface BriefResult {
  questions: BriefQuestion[];
  talkingPoints: string[];
  questionsToAsk: string[];
  gaps: string[];
  usage: Usage | null;
}

export async function generateBrief(ctx: AiContext, scope: VarScope, signal?: AbortSignal): Promise<BriefResult> {
  const { text, usage } = await completeChat(
    ctx.config,
    ctx.apiKey,
    requestFor(ctx, 'interviewBrief', scope, { temperature: 0.5 }),
    {},
    signal,
  );
  return { ...decodeBrief(extractJson(text)), usage };
}

export interface FeedbackResult {
  starAdherence: number;
  specificity: number;
  relevance: number;
  notes: string;
  usage: Usage | null;
}

export async function scoreAnswer(ctx: AiContext, scope: VarScope, signal?: AbortSignal): Promise<FeedbackResult> {
  const { text, usage } = await completeChat(
    ctx.config,
    ctx.apiKey,
    requestFor(ctx, 'mockFeedback', scope, { temperature: 0.3 }),
    {},
    signal,
  );
  return { ...decodeFeedback(extractJson(text)), usage };
}

export async function parseJobDescription(ctx: AiContext, scope: VarScope, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const { text } = await completeChat(ctx.config, ctx.apiKey, requestFor(ctx, 'jdParsing', scope, { temperature: 0.1 }), {}, signal);
  return jsonRecord(extractJson(text));
}

export interface CompatibilityResult {
  overallScore: number;
  dimensions: CompatibilityDimension[];
  matchedStrengths: string[];
  gaps: CompatibilityGap[];
  recommendations: string[];
  assumptions: string[];
  usage: Usage | null;
}

export async function checkCompatibility(ctx: AiContext, scope: VarScope, signal?: AbortSignal): Promise<CompatibilityResult> {
  const { text, usage } = await completeChat(
    ctx.config,
    ctx.apiKey,
    requestFor(ctx, 'compatibility', scope, { temperature: 0.2 }),
    {},
    signal,
  );
  return { ...decodeCompatibility(extractJson(text)), usage };
}

export async function extractProfile(ctx: AiContext, scope: VarScope, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const { text } = await completeChat(ctx.config, ctx.apiKey, requestFor(ctx, 'profileExtract', scope, { temperature: 0.1 }), {}, signal);
  return jsonRecord(extractJson(text));
}

export async function mapFields(ctx: AiContext, scope: VarScope, signal?: AbortSignal): Promise<Record<string, string>> {
  const { text } = await completeChat(ctx.config, ctx.apiKey, requestFor(ctx, 'fieldMapping', scope, { temperature: 0.1 }), {}, signal);
  return decodeStringMap(extractJson(text), 'map');
}

// --- Streaming tasks (cover letter, mock interviewer) ------------------------

export function streamCoverLetter(ctx: AiContext, scope: VarScope, signal?: AbortSignal): AsyncGenerator<StreamEvent, void, unknown> {
  return streamChat(ctx.config, ctx.apiKey, requestFor(ctx, 'coverLetter', scope, { temperature: 0.7 }), {}, signal);
}

export interface MockTurnInput {
  role: 'interviewer' | 'candidate';
  text: string;
}

/** Stream the next interviewer question given the transcript so far. */
export function streamMockTurn(
  ctx: AiContext,
  scope: VarScope,
  transcript: MockTurnInput[],
  signal?: AbortSignal,
): AsyncGenerator<StreamEvent, void, unknown> {
  const tpl = ctx.templates.mockInterview;
  const { system, user } = assembleMessages(tpl, scope);
  const history = transcript.map((t) => ({
    role: t.role === 'interviewer' ? ('assistant' as const) : ('user' as const),
    content: t.text,
  }));
  const messages: ChatRequest['messages'] = [{ role: 'system', content: system }, { role: 'user', content: user }, ...history];
  // If the last turn was the candidate (or empty), ask the model for the next question.
  if (transcript.length === 0 || transcript[transcript.length - 1]?.role === 'candidate') {
    messages.push({ role: 'user', content: 'Ask your next interview question now. One question only.' });
  }
  return streamChat(ctx.config, ctx.apiKey, { model: modelForTask(ctx.config, 'mockInterview'), messages, temperature: 0.8 }, {}, signal);
}

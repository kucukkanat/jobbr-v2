/**
 * OpenAI-compatible chat client with SSE streaming (PRD §3, §7).
 *
 * This module is intentionally environment-agnostic (uses only fetch + web
 * streams) so it runs in the MV3 worker AND under Node in the e2e suite.
 *
 * Key boundary: the apiKey is passed in per-call and used only to build the
 * Authorization header. It is never stored here, never logged, and never put
 * into any thrown error.
 */

import { AiError, classifyStatus, fromThrown } from './errors';
import { headersFor, type ProviderConfig } from './providers';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface Usage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface ChatRequest {
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  /** Ask the provider to emit a strict JSON object. */
  jsonMode?: boolean;
}

export type StreamEvent =
  { type: 'delta'; text: string } | { type: 'usage'; usage: Usage } | { type: 'done'; text: string; usage: Usage | null };

export interface RetryOptions {
  maxRetries: number;
  baseDelayMs: number;
  timeoutMs: number;
}

export const DEFAULT_RETRY: RetryOptions = {
  maxRetries: 3,
  baseDelayMs: 600,
  timeoutMs: 90_000,
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function buildBody(req: ChatRequest, stream: boolean): string {
  const body: Record<string, unknown> = {
    model: req.model,
    messages: req.messages,
    stream,
    temperature: req.temperature ?? 0.7,
  };
  if (req.maxTokens != null) body['max_tokens'] = req.maxTokens;
  if (req.jsonMode) body['response_format'] = { type: 'json_object' };
  if (stream) body['stream_options'] = { include_usage: true };
  return JSON.stringify(body);
}

function normalizeUsage(raw: unknown): Usage | null {
  if (!raw || typeof raw !== 'object') return null;
  const u = raw as Record<string, unknown>;
  const prompt = Number(u['prompt_tokens'] ?? 0);
  const completion = Number(u['completion_tokens'] ?? 0);
  const total = Number(u['total_tokens'] ?? prompt + completion);
  if (!prompt && !completion && !total) return null;
  return { promptTokens: prompt, completionTokens: completion, totalTokens: total };
}

/**
 * Stream a chat completion. Yields delta events as tokens arrive, then a final
 * 'done' event with the full text and usage (if the provider reports it).
 *
 * `signal` lets the caller abort (cancel button). Network/5xx failures are
 * retried with exponential backoff + jitter BEFORE the stream starts; once
 * bytes are flowing we don't retry (can't replay a partial stream safely).
 */
export async function* streamChat(
  config: ProviderConfig,
  apiKey: string,
  req: ChatRequest,
  opts: Partial<RetryOptions> = {},
  signal?: AbortSignal,
): AsyncGenerator<StreamEvent, void, unknown> {
  const retry = { ...DEFAULT_RETRY, ...opts };
  const url = `${config.baseUrl.replace(/\/$/, '')}/chat/completions`;
  const headers = headersFor(config, apiKey);
  const body = buildBody(req, true);

  let lastErr: AiError | null = null;
  for (let attempt = 0; attempt <= retry.maxRetries; attempt++) {
    if (signal?.aborted) throw new AiError({ kind: 'aborted', message: 'Aborted', retryable: false });
    const timeout = new AbortController();
    const onAbort = () => timeout.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => timeout.abort(), retry.timeoutMs);

    try {
      const res = await fetch(url, { method: 'POST', headers, body, signal: timeout.signal });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        const err = classifyStatus(res.status, text);
        if (err.retryable && attempt < retry.maxRetries) {
          lastErr = err;
          clearTimeout(timer);
          signal?.removeEventListener('abort', onAbort);
          await sleep(backoff(retry.baseDelayMs, attempt));
          continue;
        }
        throw err;
      }
      if (!res.body) throw new AiError({ kind: 'network', message: 'No response body', retryable: true });

      // Stream is live — relay deltas. No retry past this point.
      yield* parseSse(res.body, signal);
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      return;
    } catch (err) {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      const aiErr =
        err instanceof AiError
          ? err
          : timeout.signal.aborted && !signal?.aborted
            ? new AiError({ kind: 'timeout', message: 'Request timed out', retryable: true })
            : fromThrown(err);
      if (aiErr.retryable && attempt < retry.maxRetries) {
        lastErr = aiErr;
        await sleep(backoff(retry.baseDelayMs, attempt));
        continue;
      }
      throw aiErr;
    }
  }
  throw lastErr ?? new AiError({ kind: 'unknown', message: 'Exhausted retries', retryable: false });
}

function backoff(base: number, attempt: number): number {
  const expo = base * 2 ** attempt;
  const jitter = expo * 0.25 * Math.random();
  return Math.min(expo + jitter, 15_000);
}

/** Parse an SSE response body into stream events. Exported for unit testing. */
export async function* parseSse(stream: ReadableStream<Uint8Array>, signal?: AbortSignal): AsyncGenerator<StreamEvent, void, unknown> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let full = '';
  let usage: Usage | null = null;

  try {
    for (;;) {
      if (signal?.aborted) throw new AiError({ kind: 'aborted', message: 'Aborted', retryable: false });
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      // SSE events are separated by a blank line.
      let sep: number;
      while ((sep = buffer.indexOf('\n\n')) !== -1) {
        const rawEvent = buffer.slice(0, sep);
        buffer = buffer.slice(sep + 2);
        for (const ev of parseEventBlock(rawEvent)) {
          if (ev.type === 'delta') full += ev.text;
          if (ev.type === 'usage') usage = ev.usage;
          yield ev;
        }
      }
    }
  } finally {
    reader.releaseLock();
  }

  yield { type: 'done', text: full, usage };
}

function* parseEventBlock(block: string): Generator<StreamEvent> {
  for (const line of block.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) continue;
    const data = trimmed.slice(5).trim();
    if (data === '[DONE]') return;
    let json: unknown;
    try {
      json = JSON.parse(data);
    } catch {
      continue; // ignore keep-alive / comment lines
    }
    const obj = json as { choices?: Array<{ delta?: { content?: string } }>; usage?: unknown };
    const content = obj.choices?.[0]?.delta?.content;
    if (typeof content === 'string' && content.length > 0) {
      yield { type: 'delta', text: content };
    }
    const usage = normalizeUsage(obj.usage);
    if (usage) yield { type: 'usage', usage };
  }
}

/** Non-streaming convenience wrapper. Collects a full completion. */
export async function completeChat(
  config: ProviderConfig,
  apiKey: string,
  req: ChatRequest,
  opts: Partial<RetryOptions> = {},
  signal?: AbortSignal,
): Promise<{ text: string; usage: Usage | null }> {
  let text = '';
  let usage: Usage | null = null;
  for await (const ev of streamChat(config, apiKey, req, opts, signal)) {
    if (ev.type === 'delta') text += ev.text;
    if (ev.type === 'done') usage = ev.usage;
  }
  return { text, usage };
}

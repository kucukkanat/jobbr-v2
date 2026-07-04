/**
 * Tolerant JSON extraction for structured AI responses.
 *
 * Even with response_format=json_object, some providers/models wrap output in
 * ```json fences or add a stray sentence. We strip fences, then fall back to
 * extracting the first balanced {...} block before giving up.
 */

import { AiError } from './errors';

export function extractJson(raw: string): unknown {
  const cleaned = stripFences(raw).trim();
  // Fast path: the whole thing is JSON.
  try {
    return JSON.parse(cleaned);
  } catch {
    // fall through to balanced-block extraction
  }
  const block = firstBalancedObject(cleaned);
  if (block) {
    try {
      return JSON.parse(block);
    } catch {
      /* noop */
    }
  }
  throw new AiError({ kind: 'parse', message: 'Response was not valid JSON', retryable: true });
}

function stripFences(text: string): string {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return fence?.[1] ?? text;
}

/** Find the first balanced { } object accounting for strings/escapes. */
function firstBalancedObject(text: string): string | null {
  const start = text.indexOf('{');
  if (start === -1) return null;
  let depth = 0;
  let inStr = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

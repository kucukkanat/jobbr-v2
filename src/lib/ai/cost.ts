/**
 * Cost / token UX (PRD §7). Pre-action estimates, running spend, per-model
 * hints. Prices are USD per 1M tokens, kept as a small static table for the
 * popular presets; unknown models fall back to a conservative default so we
 * never under-warn the user.
 */

import type { Usage } from './client';

export interface ModelPrice {
  inputPerM: number;
  outputPerM: number;
}

// Indicative public prices (USD / 1M tokens). Approximate — surfaced as hints,
// not billing. The provider response usage is the source of truth for actuals.
export const MODEL_PRICES: Record<string, ModelPrice> = {
  'openai/gpt-4o-mini': { inputPerM: 0.15, outputPerM: 0.6 },
  'openai/gpt-4o': { inputPerM: 2.5, outputPerM: 10 },
  'anthropic/claude-3.5-sonnet': { inputPerM: 3, outputPerM: 15 },
  'anthropic/claude-3.5-haiku': { inputPerM: 0.8, outputPerM: 4 },
  'google/gemini-flash-1.5': { inputPerM: 0.075, outputPerM: 0.3 },
  'meta-llama/llama-3.1-70b-instruct': { inputPerM: 0.4, outputPerM: 0.4 },
  'deepseek-chat': { inputPerM: 0.27, outputPerM: 1.1 },
  'deepseek-reasoner': { inputPerM: 0.55, outputPerM: 2.19 },
};

const FALLBACK_PRICE: ModelPrice = { inputPerM: 3, outputPerM: 15 };

export function priceFor(model: string): ModelPrice {
  return MODEL_PRICES[model] ?? FALLBACK_PRICE;
}

/**
 * Rough token estimate from characters. ~4 chars/token is the well-worn
 * heuristic for English; good enough for a pre-action "~$0.003" hint.
 */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export function costOf(model: string, usage: Usage): number {
  const p = priceFor(model);
  return (usage.promptTokens / 1e6) * p.inputPerM + (usage.completionTokens / 1e6) * p.outputPerM;
}

/** Pre-action estimate: known input + an assumed completion size. */
export function estimateCost(model: string, inputText: string, expectedOutputTokens: number): number {
  const p = priceFor(model);
  const inputTokens = estimateTokens(inputText);
  return (inputTokens / 1e6) * p.inputPerM + (expectedOutputTokens / 1e6) * p.outputPerM;
}

/** Format a USD amount with sensible precision for tiny values. */
export function formatCost(usd: number): string {
  if (usd <= 0) return '$0.00';
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  if (usd < 1) return `$${usd.toFixed(3)}`;
  return `$${usd.toFixed(2)}`;
}

export interface SpendLedger {
  totalUsd: number;
  totalTokens: number;
  byModel: Record<string, { usd: number; tokens: number; calls: number }>;
}

export const emptyLedger = (): SpendLedger => ({ totalUsd: 0, totalTokens: 0, byModel: {} });

export function recordSpend(ledger: SpendLedger, model: string, usage: Usage): SpendLedger {
  const usd = costOf(model, usage);
  const prev = ledger.byModel[model] ?? { usd: 0, tokens: 0, calls: 0 };
  return {
    totalUsd: ledger.totalUsd + usd,
    totalTokens: ledger.totalTokens + usage.totalTokens,
    byModel: {
      ...ledger.byModel,
      [model]: { usd: prev.usd + usd, tokens: prev.tokens + usage.totalTokens, calls: prev.calls + 1 },
    },
  };
}

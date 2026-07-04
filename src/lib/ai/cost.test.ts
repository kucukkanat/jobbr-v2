import { describe, it, expect } from 'vitest';
import { estimateTokens, costOf, estimateCost, formatCost, recordSpend, emptyLedger, priceFor } from './cost';

describe('cost', () => {
  it('estimates tokens at ~4 chars each', () => {
    expect(estimateTokens('a'.repeat(40))).toBe(10);
  });

  it('computes cost from usage', () => {
    const c = costOf('openai/gpt-4o-mini', { promptTokens: 1_000_000, completionTokens: 1_000_000, totalTokens: 2_000_000 });
    expect(c).toBeCloseTo(0.15 + 0.6, 6);
  });

  it('falls back to a conservative price for unknown models', () => {
    expect(priceFor('some/unknown-model')).toEqual({ inputPerM: 3, outputPerM: 15 });
  });

  it('formats tiny and large costs sensibly', () => {
    expect(formatCost(0)).toBe('$0.00');
    expect(formatCost(0.0003)).toBe('$0.0003');
    expect(formatCost(0.123)).toBe('$0.123');
    expect(formatCost(2.5)).toBe('$2.50');
  });

  it('estimates pre-action cost from input text + expected output', () => {
    const est = estimateCost('openai/gpt-4o-mini', 'x'.repeat(4000), 500);
    expect(est).toBeGreaterThan(0);
  });

  it('accumulates a spend ledger immutably', () => {
    const l0 = emptyLedger();
    const l1 = recordSpend(l0, 'openai/gpt-4o', { promptTokens: 1000, completionTokens: 1000, totalTokens: 2000 });
    expect(l0.totalUsd).toBe(0); // original untouched
    expect(l1.totalTokens).toBe(2000);
    expect(l1.byModel['openai/gpt-4o']?.calls).toBe(1);
    const l2 = recordSpend(l1, 'openai/gpt-4o', { promptTokens: 1000, completionTokens: 1000, totalTokens: 2000 });
    expect(l2.byModel['openai/gpt-4o']?.calls).toBe(2);
  });
});

import { describe, expect, it } from 'vitest';
import { AiError } from './errors';
import { decodeCompatibility, decodeFeedback, decodeStringMap, decodeTailoring, jsonRecord } from './decoders';

describe('jsonRecord', () => {
  it('accepts JSON objects and rejects non-object roots', () => {
    expect(jsonRecord({ ok: true })).toEqual({ ok: true });
    expect(() => jsonRecord([])).toThrow(AiError);
    expect(() => jsonRecord(null)).toThrow(AiError);
  });
});

describe('decodeTailoring', () => {
  it('normalizes malformed diffs without inventing accepted changes', () => {
    const decoded = decodeTailoring({
      diffs: [{ op: 'nope', target: 'summary', after: 'Better summary' }],
      emphasizedKeywords: ['TypeScript', 42],
    });

    expect(decoded).toMatchObject({
      emphasizedKeywords: ['TypeScript'],
      diffs: [{ id: 'd0', op: 'replace', target: 'summary', after: 'Better summary', status: 'proposed' }],
    });
  });
});

describe('decodeFeedback', () => {
  it('clamps scores and preserves feedback notes', () => {
    const decoded = decodeFeedback({
      starAdherence: 101,
      specificity: -1,
      relevance: 42,
      notes: 'Tighten the result.',
    });

    expect(decoded).toEqual({
      starAdherence: 100,
      specificity: 0,
      relevance: 42,
      notes: 'Tighten the result.',
    });
  });
});

describe('decodeCompatibility', () => {
  it('falls back to weighted overall when the model omits one', () => {
    const decoded = decodeCompatibility({
      dimensions: [
        { name: 'A', weight: 25, score: 100 },
        { name: 'B', weight: 75, score: 60 },
      ],
      gaps: [
        { requirement: 'Kubernetes', type: 'must-have' },
        { requirement: 'GraphQL', type: 'unknown' },
      ],
      matched_strengths: ['Backend systems', 7],
    });

    expect(decoded.overallScore).toBe(70);
    expect(decoded.matchedStrengths).toEqual(['Backend systems']);
    expect(decoded.gaps.map((g) => g.type)).toEqual(['must-have', 'nice-to-have']);
  });
});

describe('decodeStringMap', () => {
  it('keeps only string values under the named property', () => {
    expect(decodeStringMap({ map: { a: 'email', b: 1, c: 'phone' } }, 'map')).toEqual({ a: 'email', c: 'phone' });
    expect(decodeStringMap({ nope: {} }, 'map')).toEqual({});
  });
});

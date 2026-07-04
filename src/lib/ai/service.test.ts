import { describe, it, expect, afterEach } from 'vitest';
import { modelForTask, tailorResume, generateBrief, scoreAnswer, checkCompatibility, mapFields, type AiContext } from './service';
import { DEFAULT_TEMPLATES } from './prompts';
import { TASK_META } from './tasks';

function ctx(): AiContext {
  return {
    config: { provider: 'openrouter', baseUrl: 'https://example.test/v1', modelOverrides: {} },
    apiKey: 'sk-test',
    templates: DEFAULT_TEMPLATES,
  };
}

const enc = new TextEncoder();
function mockJsonStream(obj: unknown) {
  const content = JSON.stringify(obj);
  const sse = `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: [DONE]\n\n`;
  globalThis.fetch = (async () =>
    new Response(
      new ReadableStream({
        start(c) {
          c.enqueue(enc.encode(sse));
          c.close();
        },
      }),
      { status: 200 },
    )) as typeof fetch;
}

const original = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = original;
});

describe('modelForTask', () => {
  it('uses the task default when no override is set', () => {
    const cfg = { provider: 'openrouter' as const, baseUrl: '', modelOverrides: {} };
    expect(modelForTask(cfg, 'coverLetter')).toBe(TASK_META.coverLetter.defaultModel);
  });
  it('honours a per-task override', () => {
    const cfg = { provider: 'openrouter' as const, baseUrl: '', modelOverrides: { coverLetter: 'x/y' } };
    expect(modelForTask(cfg, 'coverLetter')).toBe('x/y');
  });
});

describe('tailorResume parsing', () => {
  it('normalizes diffs and defaults their status to proposed', async () => {
    mockJsonStream({
      diffs: [
        { id: 'd1', op: 'replace', target: 'bullet', experienceId: 'w1', before: 'a', after: 'b', rationale: 'why' },
        { op: 'weird', target: 'nope' }, // malformed → coerced to safe defaults
      ],
      emphasizedKeywords: ['k8s', 42],
    });
    const res = await tailorResume(ctx(), {});
    expect(res.diffs).toHaveLength(2);
    expect(res.diffs[0]).toMatchObject({ op: 'replace', target: 'bullet', status: 'proposed' });
    expect(res.diffs[1]?.op).toBe('replace'); // fallback
    expect(res.diffs[1]?.target).toBe('bullet');
    expect(res.emphasizedKeywords).toEqual(['k8s']); // non-strings dropped
  });
});

describe('generateBrief parsing', () => {
  it('coerces categories and filters non-string list items', async () => {
    mockJsonStream({
      questions: [{ category: 'technical', question: 'Q', talkingPoints: ['t', 1] }, { question: 'Q2' }],
      talkingPoints: ['tp', null],
      questionsToAsk: ['ask'],
      gaps: ['gap'],
    });
    const res = await generateBrief(ctx(), {});
    expect(res.questions[0]?.category).toBe('technical');
    expect(res.questions[1]?.category).toBe('behavioral'); // default
    expect(res.questions[0]?.talkingPoints).toEqual(['t']);
    expect(res.talkingPoints).toEqual(['tp']);
  });
});

describe('scoreAnswer parsing', () => {
  it('clamps scores into 0..100 and returns actionable notes', async () => {
    mockJsonStream({
      starAdherence: 150,
      specificity: -5,
      relevance: 70,
      notes: 'good',
    });
    const res = await scoreAnswer(ctx(), {});
    expect(res.starAdherence).toBe(100);
    expect(res.specificity).toBe(0);
    expect(res.relevance).toBe(70);
    expect(res.notes).toBe('good');
  });
});

describe('checkCompatibility parsing', () => {
  it('clamps scores, normalises gaps, and keeps the model overall', async () => {
    mockJsonStream({
      overall_score: 72,
      dimensions: [
        { name: 'Required skills', weight: 30, score: 120, rationale: 'strong' },
        { name: 'Experience', weight: 20, score: -10, rationale: 'thin' },
      ],
      matched_strengths: ['TypeScript', 5],
      gaps: [
        { requirement: 'Kubernetes', type: 'must-have', note: 'not shown' },
        { requirement: 'GraphQL', type: 'wat' },
      ],
      recommendations: ['Highlight scaling work'],
      assumptions: ['Assumed mid-level'],
    });
    const res = await checkCompatibility(ctx(), {});
    expect(res.overallScore).toBe(72);
    expect(res.dimensions[0]?.score).toBe(100); // clamped
    expect(res.dimensions[1]?.score).toBe(0); // clamped
    expect(res.matchedStrengths).toEqual(['TypeScript']);
    expect(res.gaps[0]).toMatchObject({ requirement: 'Kubernetes', type: 'must-have' });
    expect(res.gaps[1]?.type).toBe('nice-to-have'); // coerced default
  });

  it('recomputes overall from weighted dimensions when absent', async () => {
    mockJsonStream({
      dimensions: [
        { name: 'A', weight: 50, score: 80 },
        { name: 'B', weight: 50, score: 40 },
      ],
    });
    const res = await checkCompatibility(ctx(), {});
    expect(res.overallScore).toBe(60); // (80*50 + 40*50)/100
  });
});

describe('mapFields parsing', () => {
  it('keeps only string-valued mappings', async () => {
    mockJsonStream({ map: { f0: 'email', f1: 123, f2: 'phone' } });
    const res = await mapFields(ctx(), {});
    expect(res).toEqual({ f0: 'email', f2: 'phone' });
  });
});

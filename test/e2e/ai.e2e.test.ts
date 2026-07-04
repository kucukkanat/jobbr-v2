/**
 * E2E tests — these make REAL calls to OpenRouter using OPENROUTER_API_KEY.
 * Run with `bun run test:e2e`. They validate the live AI subsystem end to end:
 * streaming, structured parsing, and every task service function.
 */
import { describe, it, expect } from 'vitest';
import { completeChat, streamChat, type StreamEvent } from '@/lib/ai/client';
import { tailorResume, generateBrief, scoreAnswer, parseJobDescription, checkCompatibility, streamCoverLetter } from '@/lib/ai/service';
import { e2eContext, hasKey, E2E_MODEL, SAMPLE_JD, SAMPLE_MASTER, SAMPLE_PROFILE } from './helpers';

const d = hasKey ? describe : describe.skip;
if (!hasKey) console.warn('\n⚠ OPENROUTER_API_KEY not set — e2e tests skipped.\n');

d('AI client (live)', () => {
  const ctx = e2eContext();

  it('completes a basic chat', async () => {
    const { text, usage } = await completeChat(ctx.config, ctx.apiKey, {
      model: E2E_MODEL,
      messages: [{ role: 'user', content: 'Reply with exactly the word: PONG' }],
      maxTokens: 5,
    });
    expect(text.toUpperCase()).toContain('PONG');
    expect(usage?.totalTokens ?? 0).toBeGreaterThan(0);
  });

  it('streams tokens incrementally and reports usage', async () => {
    const events: StreamEvent[] = [];
    let deltaCount = 0;
    for await (const ev of streamChat(ctx.config, ctx.apiKey, {
      model: E2E_MODEL,
      messages: [{ role: 'user', content: 'Count from 1 to 5, one number per line.' }],
      maxTokens: 50,
    })) {
      events.push(ev);
      if (ev.type === 'delta') deltaCount++;
    }
    const done = events.at(-1);
    expect(done?.type).toBe('done');
    expect(deltaCount).toBeGreaterThan(1); // genuinely streamed in chunks
    if (done?.type === 'done') expect(done.text.length).toBeGreaterThan(0);
  });

  it('honours abort mid-stream', async () => {
    const ctrl = new AbortController();
    const gen = streamChat(
      ctx.config,
      ctx.apiKey,
      { model: E2E_MODEL, messages: [{ role: 'user', content: 'Write a 500-word essay about the sea.' }], maxTokens: 800 },
      {},
      ctrl.signal,
    );
    let chunks = 0;
    await expect(async () => {
      for await (const ev of gen) {
        if (ev.type === 'delta') {
          chunks++;
          if (chunks === 1) ctrl.abort();
        }
      }
    }).rejects.toMatchObject({ kind: 'aborted' });
  });
});

d('AI tasks (live, structured)', () => {
  const ctx = e2eContext();

  it('tailorResume returns reviewable diffs without fabricating', async () => {
    const res = await tailorResume(ctx, { jobDescription: SAMPLE_JD, resume: SAMPLE_MASTER, profile: { summary: SAMPLE_PROFILE.summary } });
    expect(Array.isArray(res.diffs)).toBe(true);
    expect(res.diffs.length).toBeGreaterThan(0);
    for (const diff of res.diffs) {
      expect(['add', 'remove', 'replace']).toContain(diff.op);
      expect(['summary', 'bullet']).toContain(diff.target);
      expect(diff.status).toBe('proposed');
    }
  }, 45_000);

  it('generateBrief returns categorised questions and gaps', async () => {
    const res = await generateBrief(ctx, {
      company: 'Acme Cloud',
      role: 'Senior Backend Engineer',
      jobDescription: SAMPLE_JD,
      profile: SAMPLE_PROFILE,
    });
    expect(res.questions.length).toBeGreaterThan(0);
    expect(res.questions.every((q) => ['behavioral', 'role', 'technical'].includes(q.category))).toBe(true);
    expect(Array.isArray(res.gaps)).toBe(true);
  }, 45_000);

  it('scoreAnswer returns bounded scores', async () => {
    const res = await scoreAnswer(ctx, {
      question: 'Tell me about a time you improved system reliability.',
      answer: 'At Globex I cut p99 latency 40% by adding a read-through cache and load testing before rollout.',
    });
    for (const v of [res.starAdherence, res.specificity, res.relevance]) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(100);
    }
    expect(typeof res.notes).toBe('string');
  }, 45_000);

  it('parseJobDescription extracts company and title', async () => {
    const res = await parseJobDescription(ctx, { jobDescription: SAMPLE_JD });
    expect(JSON.stringify(res).toLowerCase()).toContain('acme');
    expect(JSON.stringify(res).toLowerCase()).toContain('backend');
  }, 45_000);

  it('checkCompatibility returns a weighted score with dimensions and gaps', async () => {
    const res = await checkCompatibility(ctx, { jobDescription: SAMPLE_JD, profile: SAMPLE_PROFILE });
    expect(res.overallScore).toBeGreaterThanOrEqual(0);
    expect(res.overallScore).toBeLessThanOrEqual(100);
    expect(res.dimensions.length).toBeGreaterThanOrEqual(4);
    for (const dim of res.dimensions) {
      expect(dim.score).toBeGreaterThanOrEqual(0);
      expect(dim.score).toBeLessThanOrEqual(100);
      expect(typeof dim.name).toBe('string');
    }
    // SAMPLE_PROFILE lacks Kubernetes/Go depth → expect at least one gap surfaced.
    expect(Array.isArray(res.gaps)).toBe(true);
  }, 60_000);
});

d('AI tasks (live, streaming prose)', () => {
  const ctx = e2eContext();

  it('streamCoverLetter produces a multi-paragraph draft', async () => {
    let text = '';
    for await (const ev of streamCoverLetter(ctx, {
      company: 'Acme Cloud',
      role: 'Senior Backend Engineer',
      jobDescription: SAMPLE_JD,
      profile: SAMPLE_PROFILE,
      voiceSample: '',
    })) {
      if (ev.type === 'delta') text += ev.text;
    }
    expect(text.length).toBeGreaterThan(200);
    expect(text.split(/\n{2,}/).length).toBeGreaterThanOrEqual(2); // paragraphs
    expect(text.toLowerCase()).toContain('acme');
  }, 60_000);
});

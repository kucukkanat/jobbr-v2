import { describe, it, expect } from 'vitest';
import { parseSse, completeChat, type StreamEvent } from './client';
import { AiError } from './errors';
import type { ProviderConfig } from './providers';

function sseStream(chunks: string[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const c of chunks) controller.enqueue(enc.encode(c));
      controller.close();
    },
  });
}

const sseChunk = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;

describe('parseSse', () => {
  it('accumulates deltas and emits a final done with full text', async () => {
    const stream = sseStream([sseChunk('Hel'), sseChunk('lo '), sseChunk('world'), 'data: [DONE]\n\n']);
    const events: StreamEvent[] = [];
    for await (const ev of parseSse(stream)) events.push(ev);

    const deltas = events.filter((e) => e.type === 'delta');
    expect(deltas.map((d) => (d.type === 'delta' ? d.text : '')).join('')).toBe('Hello world');
    const done = events.at(-1);
    expect(done?.type).toBe('done');
    if (done?.type === 'done') expect(done.text).toBe('Hello world');
  });

  it('handles deltas split across chunk boundaries', async () => {
    const full = sseChunk('chunked');
    const mid = Math.floor(full.length / 2);
    const stream = sseStream([full.slice(0, mid), full.slice(mid), 'data: [DONE]\n\n']);
    let text = '';
    for await (const ev of parseSse(stream)) if (ev.type === 'delta') text += ev.text;
    expect(text).toBe('chunked');
  });

  it('parses usage events', async () => {
    const usage = `data: ${JSON.stringify({ choices: [{ delta: {} }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } })}\n\n`;
    const stream = sseStream([sseChunk('hi'), usage, 'data: [DONE]\n\n']);
    const events: StreamEvent[] = [];
    for await (const ev of parseSse(stream)) events.push(ev);
    const done = events.at(-1);
    expect(done?.type === 'done' && done.usage?.totalTokens).toBe(15);
  });

  it('ignores keep-alive and malformed lines', async () => {
    const stream = sseStream([': keepalive\n\n', 'data: not json\n\n', sseChunk('ok'), 'data: [DONE]\n\n']);
    let text = '';
    for await (const ev of parseSse(stream)) if (ev.type === 'delta') text += ev.text;
    expect(text).toBe('ok');
  });

  it('aborts when signal is already aborted', async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    const stream = sseStream([sseChunk('x')]);
    await expect(async () => {
      for await (const _ of parseSse(stream, ctrl.signal)) void _;
    }).rejects.toBeInstanceOf(AiError);
  });
});

describe('completeChat (mocked fetch)', () => {
  const config: ProviderConfig = { provider: 'openrouter', baseUrl: 'https://example.test/v1', modelOverrides: {} };

  it('collects a full completion from a streamed response', async () => {
    const original = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(sseStream([sseChunk('a'), sseChunk('b'), 'data: [DONE]\n\n']), { status: 200 })) as typeof fetch;
    try {
      const { text } = await completeChat(config, 'sk-test', { model: 'm', messages: [{ role: 'user', content: 'hi' }] });
      expect(text).toBe('ab');
    } finally {
      globalThis.fetch = original;
    }
  });

  it('maps a 401 to an auth AiError and does not retry', async () => {
    const original = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      return new Response('unauthorized', { status: 401 });
    }) as typeof fetch;
    try {
      await expect(completeChat(config, 'bad', { model: 'm', messages: [{ role: 'user', content: 'hi' }] })).rejects.toMatchObject({
        kind: 'auth',
      });
      expect(calls).toBe(1);
    } finally {
      globalThis.fetch = original;
    }
  });

  it('retries on 500 then succeeds', async () => {
    const original = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      if (calls === 1) return new Response('boom', { status: 500 });
      return new Response(sseStream([sseChunk('ok'), 'data: [DONE]\n\n']), { status: 200 });
    }) as typeof fetch;
    try {
      const { text } = await completeChat(config, 'sk', { model: 'm', messages: [{ role: 'user', content: 'hi' }] }, { baseDelayMs: 1 });
      expect(text).toBe('ok');
      expect(calls).toBe(2);
    } finally {
      globalThis.fetch = original;
    }
  });

  it('never includes the api key in a thrown error', async () => {
    const original = globalThis.fetch;
    const secret = 'sk-super-secret-key-12345';
    globalThis.fetch = (async () => new Response('bad request details', { status: 400 })) as typeof fetch;
    try {
      const err = await completeChat(config, secret, { model: 'm', messages: [] }).catch((e) => e);
      expect(JSON.stringify(err instanceof AiError ? err.toShape() : err)).not.toContain(secret);
      expect(String(err)).not.toContain(secret);
    } finally {
      globalThis.fetch = original;
    }
  });
});

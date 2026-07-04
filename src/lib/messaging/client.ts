/**
 * Client-side messaging — used by UI surfaces and content scripts to talk to
 * the worker. One fresh port per request keeps correlation trivial and lets the
 * port close cleanly on completion (releasing the worker to idle).
 */

import { PORT_NAME, type ClientRequest, type OneShotRequest, type OneShotResults, type WorkerMessage } from './protocol';
import { AiError } from '@/lib/ai/errors';
import type { Usage } from '@/lib/ai/client';

let seq = 0;
const nextId = (): string => `${Date.now().toString(36)}-${(seq++).toString(36)}`;

/** Send a one-shot request and await its typed result. */
export function callWorker<T extends OneShotRequest['type']>(req: Extract<OneShotRequest, { type: T }>): Promise<OneShotResults[T]> {
  return new Promise((resolve, reject) => {
    const id = nextId();
    const port = chrome.runtime.connect({ name: PORT_NAME });
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      try {
        port.disconnect();
      } catch {
        /* noop */
      }
      fn();
    };
    port.onMessage.addListener((msg: WorkerMessage) => {
      if (msg.id !== id) return;
      if (msg.kind === 'result') finish(() => resolve(msg.result as OneShotResults[T]));
      else if (msg.kind === 'error') finish(() => reject(new AiError(msg.error)));
    });
    port.onDisconnect.addListener(() => {
      finish(() => reject(new AiError({ kind: 'network', message: 'Worker disconnected', retryable: true })));
    });
    port.postMessage({ id, ...req } satisfies { id: string } & ClientRequest);
  });
}

export interface StreamHandle {
  /** Resolves with the full text when the stream completes. */
  done: Promise<{ text: string; usage: Usage | null }>;
  /** Cancel the in-flight stream. */
  cancel(): void;
}

/** Start a streaming request; deltas are delivered to onChunk as they arrive. */
export function streamWorker(
  req: Extract<ClientRequest, { type: 'coverLetter' | 'mockTurn' }>,
  onChunk: (text: string) => void,
): StreamHandle {
  const id = nextId();
  const port = chrome.runtime.connect({ name: PORT_NAME });
  let settled = false;

  const done = new Promise<{ text: string; usage: Usage | null }>((resolve, reject) => {
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      try {
        port.disconnect();
      } catch {
        /* noop */
      }
      fn();
    };
    port.onMessage.addListener((msg: WorkerMessage) => {
      if (msg.id !== id) return;
      switch (msg.kind) {
        case 'chunk':
          onChunk(msg.text);
          break;
        case 'done':
          finish(() => resolve({ text: msg.text, usage: msg.usage }));
          break;
        case 'error':
          finish(() => reject(new AiError(msg.error)));
          break;
        default:
          break;
      }
    });
    port.onDisconnect.addListener(() => {
      finish(() => reject(new AiError({ kind: 'aborted', message: 'Stream closed', retryable: false })));
    });
    port.postMessage({ id, ...req });
  });

  return {
    done,
    cancel() {
      if (settled) return;
      try {
        port.postMessage({ id, type: 'cancel' });
        port.disconnect();
      } catch {
        /* noop */
      }
      settled = true;
    },
  };
}

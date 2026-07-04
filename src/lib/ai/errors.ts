/**
 * Typed AI errors (PRD §7 reliability). Failures are modelled in the type
 * system and surfaced clearly. Crucially: the API key is NEVER included in any
 * error payload or message.
 */

export type AiErrorKind =
  | 'auth' // bad/expired key
  | 'rate_limit' // 429
  | 'insufficient_credit' // 402 / provider "out of credit"
  | 'bad_request' // 400 — usually a model/param problem
  | 'not_found' // 404 — model id wrong
  | 'server' // 5xx
  | 'timeout'
  | 'network'
  | 'aborted'
  | 'parse' // couldn't parse a structured response
  | 'unknown';

export interface AiErrorShape {
  kind: AiErrorKind;
  message: string;
  status?: number;
  retryable: boolean;
}

export class AiError extends Error implements AiErrorShape {
  readonly kind: AiErrorKind;
  readonly status?: number;
  readonly retryable: boolean;

  constructor(shape: AiErrorShape) {
    super(shape.message);
    this.name = 'AiError';
    this.kind = shape.kind;
    this.status = shape.status;
    this.retryable = shape.retryable;
  }

  /** A user-facing message. Safe to display; never contains the key. */
  get userMessage(): string {
    switch (this.kind) {
      case 'auth':
        return 'Your API key was rejected. Check it in Settings.';
      case 'rate_limit':
        return 'Provider rate limit hit. Wait a moment and try again.';
      case 'insufficient_credit':
        return 'Your provider account is out of credit.';
      case 'not_found':
        return 'That model id was not found on your provider.';
      case 'bad_request':
        return `The request was rejected: ${this.message}`;
      case 'server':
        return 'The provider had a server error. Try again shortly.';
      case 'timeout':
        return 'The request timed out.';
      case 'network':
        return 'Network error reaching the provider.';
      case 'aborted':
        return 'Request cancelled.';
      case 'parse':
        return 'The model returned an unexpected format. Try regenerating.';
      default:
        return this.message || 'Something went wrong.';
    }
  }

  /** Plain object safe to send over a port (no Error prototype noise). */
  toShape(): AiErrorShape {
    return { kind: this.kind, message: this.message, status: this.status, retryable: this.retryable };
  }
}

export function classifyStatus(status: number, body: string): AiError {
  const snippet = body.slice(0, 300);
  if (status === 401 || status === 403) return new AiError({ kind: 'auth', message: 'Unauthorized', status, retryable: false });
  if (status === 402) return new AiError({ kind: 'insufficient_credit', message: 'Payment required', status, retryable: false });
  if (status === 404) return new AiError({ kind: 'not_found', message: snippet || 'Not found', status, retryable: false });
  if (status === 429) return new AiError({ kind: 'rate_limit', message: 'Too many requests', status, retryable: true });
  if (status >= 500) return new AiError({ kind: 'server', message: `Server error ${status}`, status, retryable: true });
  if (status === 400) return new AiError({ kind: 'bad_request', message: snippet || 'Bad request', status, retryable: false });
  return new AiError({ kind: 'unknown', message: `HTTP ${status}: ${snippet}`, status, retryable: status >= 500 });
}

export function fromThrown(err: unknown): AiError {
  if (err instanceof AiError) return err;
  if (err instanceof DOMException && err.name === 'AbortError') {
    return new AiError({ kind: 'aborted', message: 'Aborted', retryable: false });
  }
  const message = err instanceof Error ? err.message : String(err);
  if (/timed out|timeout/i.test(message)) return new AiError({ kind: 'timeout', message, retryable: true });
  return new AiError({ kind: 'network', message, retryable: true });
}

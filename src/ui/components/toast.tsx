import { createContext, type ComponentChildren } from 'preact';
import { useContext, useState, useCallback, useRef } from 'preact/hooks';
import { IconCheck, IconX, IconSpark } from './Icon';
import { testId } from '@/ui/lib/testIds';

type ToastTone = 'success' | 'error' | 'info';
interface Toast {
  id: number;
  tone: ToastTone;
  message: string;
  leaving?: boolean;
}

interface ToastApi {
  success: (m: string) => void;
  error: (m: string) => void;
  info: (m: string) => void;
}

const ToastCtx = createContext<ToastApi>({ success: () => {}, error: () => {}, info: () => {} });

const AUTO_DISMISS_MS = 4000;
/** Matches --dur so the toast-out keyframes finish before removal. */
const TOAST_OUT_MS = 160;

/** Running auto-dismiss deadline, or the time left while paused on hover. */
type Timer = { handle: ReturnType<typeof setTimeout>; endsAt: number } | { remaining: number };

export function ToastProvider({ children }: { children: ComponentChildren }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(0);
  const timers = useRef(new Map<number, Timer>());

  const dismiss = useCallback((id: number) => {
    timers.current.delete(id);
    setToasts((t) => t.map((x) => (x.id === id ? { ...x, leaving: true } : x)));
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), TOAST_OUT_MS);
  }, []);

  const schedule = useCallback(
    (id: number, ms: number) => {
      timers.current.set(id, { handle: setTimeout(() => dismiss(id), ms), endsAt: Date.now() + ms });
    },
    [dismiss],
  );

  const pause = useCallback((id: number) => {
    const t = timers.current.get(id);
    if (!t || !('handle' in t)) return;
    clearTimeout(t.handle);
    timers.current.set(id, { remaining: Math.max(0, t.endsAt - Date.now()) });
  }, []);

  const resume = useCallback(
    (id: number) => {
      const t = timers.current.get(id);
      if (t && 'remaining' in t) schedule(id, t.remaining);
    },
    [schedule],
  );

  const push = useCallback(
    (tone: ToastTone, message: string) => {
      const id = Date.now() + nextId.current++;
      setToasts((t) => [...t, { id, tone, message }]);
      // Errors persist until explicitly dismissed.
      if (tone !== 'error') schedule(id, AUTO_DISMISS_MS);
    },
    [schedule],
  );

  const api: ToastApi = {
    success: (m) => push('success', m),
    error: (m) => push('error', m),
    info: (m) => push('info', m),
  };

  return (
    <ToastCtx.Provider value={api}>
      {children}
      <div class="toast-stack" data-testid="toast-stack">
        {toasts.map((t) => (
          <div
            key={t.id}
            class={`toast toast-${t.tone}`}
            data-closing={t.leaving || undefined}
            role={t.tone === 'error' ? 'alert' : 'status'}
            aria-live={t.tone === 'error' ? undefined : 'polite'}
            onMouseEnter={() => pause(t.id)}
            onMouseLeave={() => resume(t.id)}
            data-testid={testId('toast', t.tone)}
          >
            {t.tone === 'success' ? <IconCheck size={16} /> : t.tone === 'error' ? <IconX size={16} /> : <IconSpark size={16} />}
            <span data-testid={testId('toast-message', t.tone)}>{t.message}</span>
            <button
              class="btn-unstyled toast-dismiss"
              onClick={() => dismiss(t.id)}
              aria-label="Dismiss"
              data-testid={testId('toast-dismiss', t.tone)}
            >
              <IconX size={14} />
            </button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast(): ToastApi {
  return useContext(ToastCtx);
}

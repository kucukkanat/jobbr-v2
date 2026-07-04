import { useEffect, useState, useRef } from 'preact/hooks';
import { liveQuery } from 'dexie';

/**
 * Subscribe to a Dexie liveQuery and re-render on change. The querier is
 * re-subscribed when `deps` change (so filters can be dynamic).
 */
export function useLiveQuery<T>(querier: () => T | Promise<T>, deps: unknown[] = [], initial?: T): T | undefined {
  const [value, setValue] = useState<T | undefined>(initial);
  const querierRef = useRef(querier);
  querierRef.current = querier;

  useEffect(() => {
    const sub = liveQuery(() => querierRef.current()).subscribe({
      next: (v) => setValue(v),
      error: (e) => console.error('liveQuery error', e),
    });
    return () => sub.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return value;
}

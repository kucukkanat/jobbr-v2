import { useEffect, useState, useCallback } from 'preact/hooks';

/**
 * Bind a piece of chrome.storage.local-backed config to component state, with
 * cross-surface live updates (e.g. options page edits reflect in the popup).
 */
export function useStore<T>(read: () => Promise<T>, subscribeKeys: string[]): [T | undefined, () => void] {
  const [value, setValue] = useState<T | undefined>(undefined);

  const refresh = useCallback(() => {
    void read().then(setValue);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    refresh();
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== 'local') return;
      if (subscribeKeys.some((k) => k in changes)) refresh();
    };
    chrome.storage?.onChanged?.addListener(listener);
    return () => chrome.storage?.onChanged?.removeListener(listener);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return [value, refresh];
}

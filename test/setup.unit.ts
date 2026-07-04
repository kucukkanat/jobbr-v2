import 'fake-indexeddb/auto';

// Minimal chrome.* surface for unit tests that touch storage/runtime.
// Repos use a vault abstraction, so most tests don't need this — but the
// few that do get a deterministic in-memory shim here, including a working
// storage.onChanged so cross-surface subscription logic is exercised.
const store = new Map<string, unknown>();
type Listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => void;
const listeners = new Set<Listener>();

function emit(changes: Record<string, chrome.storage.StorageChange>): void {
  for (const l of listeners) l(changes, 'local');
}

const chromeShim = {
  storage: {
    local: {
      get: async (keys?: string | string[] | null) => {
        if (keys == null) return Object.fromEntries(store);
        const list = Array.isArray(keys) ? keys : [keys];
        return Object.fromEntries(list.filter((k) => store.has(k)).map((k) => [k, store.get(k)]));
      },
      set: async (items: Record<string, unknown>) => {
        const changes: Record<string, chrome.storage.StorageChange> = {};
        for (const [k, v] of Object.entries(items)) {
          changes[k] = { oldValue: store.get(k), newValue: v };
          store.set(k, v);
        }
        emit(changes);
      },
      remove: async (keys: string | string[]) => {
        const changes: Record<string, chrome.storage.StorageChange> = {};
        for (const k of Array.isArray(keys) ? keys : [keys]) {
          changes[k] = { oldValue: store.get(k), newValue: undefined };
          store.delete(k);
        }
        emit(changes);
      },
      clear: async () => store.clear(),
    },
    onChanged: {
      addListener: (l: Listener) => listeners.add(l),
      removeListener: (l: Listener) => listeners.delete(l),
    },
  },
  runtime: {
    id: 'test-extension',
    lastError: undefined,
  },
} as unknown as typeof chrome;

globalThis.chrome = chromeShim;

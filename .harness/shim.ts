/* Minimal chrome.* shim so extension modules run in a plain tab. Must be the
   first import of the harness entry so it's evaluated before any app module. */
const mem = new Map<string, unknown>();

const storageLocal = {
  get: (key: string | string[] | Record<string, unknown>) => {
    const keys = typeof key === 'string' ? [key] : Array.isArray(key) ? key : Object.keys(key);
    return Promise.resolve(Object.fromEntries(keys.filter((k) => mem.has(k)).map((k) => [k, mem.get(k)])));
  },
  set: (obj: Record<string, unknown>) => {
    for (const [k, v] of Object.entries(obj)) mem.set(k, v);
    return Promise.resolve();
  },
};

(globalThis as { chrome?: unknown }).chrome = {
  storage: {
    local: storageLocal,
    onChanged: { addListener: () => undefined, removeListener: () => undefined },
  },
  runtime: {
    connect: () => {
      throw new Error('AI calls are unavailable in the harness');
    },
  },
};

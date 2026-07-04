/**
 * Vault abstraction (PRD §9). All storage reads/writes go through a thin layer
 * so opt-in passphrase/PRF encryption can be added in v2 without touching call
 * sites. For v1 this is OS-trust plaintext in chrome.storage.local — a
 * deliberate, documented choice.
 *
 * The BYOK key is stored ONLY here, under a dedicated namespace, separate from
 * Dexie. Key hygiene: masked display (last-4), never logged, never exported in
 * plaintext alongside data.
 */

const KEY_STORAGE = 'vault.apiKey';

export interface KeyVault {
  get(): Promise<string | null>;
  set(key: string): Promise<void>;
  clear(): Promise<void>;
  has(): Promise<boolean>;
}

/** chrome.storage.local-backed vault. */
export const keyVault: KeyVault = {
  async get() {
    const res = await chrome.storage.local.get(KEY_STORAGE);
    const v = res[KEY_STORAGE];
    return typeof v === 'string' && v.length > 0 ? v : null;
  },
  async set(key) {
    await chrome.storage.local.set({ [KEY_STORAGE]: key });
  },
  async clear() {
    await chrome.storage.local.remove(KEY_STORAGE);
  },
  async has() {
    return (await this.get()) !== null;
  },
};

/** Show only the last 4 characters of a key. Safe for UI. */
export function maskKey(key: string): string {
  if (key.length <= 4) return '••••';
  return `••••••••${key.slice(-4)}`;
}

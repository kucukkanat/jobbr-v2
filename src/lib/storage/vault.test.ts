import { describe, it, expect, beforeEach } from 'vitest';
import { keyVault, maskKey } from './vault';

beforeEach(async () => {
  await chrome.storage.local.clear();
});

describe('keyVault', () => {
  it('reports absence, stores, reads, and clears the key', async () => {
    expect(await keyVault.has()).toBe(false);
    expect(await keyVault.get()).toBeNull();

    await keyVault.set('sk-abc123');
    expect(await keyVault.has()).toBe(true);
    expect(await keyVault.get()).toBe('sk-abc123');

    await keyVault.clear();
    expect(await keyVault.has()).toBe(false);
  });

  it('treats an empty string as no key', async () => {
    await keyVault.set('');
    expect(await keyVault.get()).toBeNull();
  });
});

describe('maskKey', () => {
  it('shows only the last 4 characters', () => {
    expect(maskKey('sk-1234567890')).toMatch(/7890$/);
    expect(maskKey('sk-1234567890')).not.toContain('123456');
  });
  it('fully masks very short keys', () => {
    expect(maskKey('abc')).toBe('••••');
  });
});

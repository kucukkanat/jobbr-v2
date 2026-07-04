import { describe, it, expect } from 'vitest';
import { encryptBundle, decryptBundle, isEncryptedBundle, DecryptError } from './crypto';

describe('crypto export/import', () => {
  const payload = { hello: 'world', nested: { n: 42, arr: [1, 2, 3] }, unicode: 'café — résumé ✨' };

  it('round-trips a payload with the correct passphrase', async () => {
    const bundle = await encryptBundle(payload, 'correct horse battery staple');
    expect(isEncryptedBundle(bundle)).toBe(true);
    const out = await decryptBundle(bundle, 'correct horse battery staple');
    expect(out).toEqual(payload);
  });

  it('fails to decrypt with the wrong passphrase', async () => {
    const bundle = await encryptBundle(payload, 'right');
    await expect(decryptBundle(bundle, 'wrong')).rejects.toBeInstanceOf(DecryptError);
  });

  it('produces unique salt+iv per export (no deterministic ciphertext)', async () => {
    const a = await encryptBundle(payload, 'pw');
    const b = await encryptBundle(payload, 'pw');
    expect(a.salt).not.toBe(b.salt);
    expect(a.iv).not.toBe(b.iv);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });

  it('rejects an empty passphrase on encrypt', async () => {
    await expect(encryptBundle(payload, '')).rejects.toThrow();
  });

  it('rejects a non-bundle on decrypt', async () => {
    await expect(
      // @ts-expect-error intentionally wrong shape
      decryptBundle({ magic: 'NOPE', version: 1, salt: '', iv: '', ciphertext: '', kdf: 'PBKDF2-SHA256', iterations: 1 }, 'pw'),
    ).rejects.toBeInstanceOf(DecryptError);
  });

  it('detects tampering (modified ciphertext) via AES-GCM auth', async () => {
    const bundle = await encryptBundle(payload, 'pw');
    const tampered = { ...bundle, ciphertext: bundle.ciphertext.slice(0, -4) + 'AAAA' };
    await expect(decryptBundle(tampered, 'pw')).rejects.toBeInstanceOf(DecryptError);
  });
});

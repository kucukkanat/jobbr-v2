/**
 * Encrypted export/import (PRD §6, §9). At-rest storage is plaintext by design,
 * but EXPORT BUNDLES are passphrase-encrypted because a backup travels off the
 * machine. AES-GCM with a PBKDF2-derived key.
 *
 * Uses only Web Crypto (available in the worker and in Node 20+), so it
 * unit-tests without a browser.
 */

const PBKDF2_ITERATIONS = 310_000; // OWASP-ish floor for PBKDF2-SHA256
const SALT_BYTES = 16;
const IV_BYTES = 12;
const MAGIC = 'JSCBUNDLE'; // identifies our format
const FORMAT_VERSION = 1;

export interface EncryptedBundle {
  magic: typeof MAGIC;
  version: number;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string; // base64
  iv: string; // base64
  ciphertext: string; // base64
}

const enc = new TextEncoder();
const dec = new TextDecoder();

function toB64(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = '';
  for (const b of arr) bin += String.fromCharCode(b);
  return btoa(bin);
}

function fromB64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Encrypt an arbitrary JSON-serialisable payload into a portable bundle. */
export async function encryptBundle(payload: unknown, passphrase: string): Promise<EncryptedBundle> {
  if (!passphrase) throw new Error('A passphrase is required to encrypt an export.');
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const key = await deriveKey(passphrase, salt, PBKDF2_ITERATIONS);
  const plaintext = enc.encode(JSON.stringify(payload));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, plaintext);
  return {
    magic: MAGIC,
    version: FORMAT_VERSION,
    kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    salt: toB64(salt),
    iv: toB64(iv),
    ciphertext: toB64(ciphertext),
  };
}

export class DecryptError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DecryptError';
  }
}

/** Decrypt a bundle back to its payload. Wrong passphrase => DecryptError. */
export async function decryptBundle<T = unknown>(bundle: EncryptedBundle, passphrase: string): Promise<T> {
  if (bundle.magic !== MAGIC) throw new DecryptError('Not a Job-Seeker Copilot backup file.');
  if (bundle.version !== FORMAT_VERSION) throw new DecryptError(`Unsupported backup version: ${bundle.version}`);
  const salt = fromB64(bundle.salt);
  const iv = fromB64(bundle.iv);
  const key = await deriveKey(passphrase, salt, bundle.iterations);
  let plaintext: ArrayBuffer;
  try {
    plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, fromB64(bundle.ciphertext) as BufferSource);
  } catch {
    // AES-GCM auth failure — almost always a wrong passphrase or tampering.
    throw new DecryptError('Could not decrypt — wrong passphrase or corrupted file.');
  }
  return JSON.parse(dec.decode(plaintext)) as T;
}

export function isEncryptedBundle(value: unknown): value is EncryptedBundle {
  return !!value && typeof value === 'object' && (value as { magic?: unknown }).magic === MAGIC;
}

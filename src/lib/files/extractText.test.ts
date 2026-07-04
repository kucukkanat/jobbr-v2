import { describe, it, expect } from 'vitest';
import { extKind, extractFileText, ACCEPT } from './extractText';

function file(name: string, bytes: Uint8Array | string, type = ''): File {
  const data = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
  return new File([data as BlobPart], name, { type });
}

describe('extKind', () => {
  it('detects by extension and mime', () => {
    expect(extKind(file('cv.pdf', ''))).toBe('pdf');
    expect(extKind(file('cv.docx', ''))).toBe('docx');
    expect(extKind(file('cv.doc', ''))).toBe('doc');
    expect(extKind(file('blob', '', 'application/pdf'))).toBe('pdf');
    expect(extKind(file('cv.rtf', ''))).toBe('unknown');
  });
});

describe('ACCEPT', () => {
  it('lists the supported types', () => {
    expect(ACCEPT).toContain('.pdf');
    expect(ACCEPT).toContain('.docx');
    expect(ACCEPT).toContain('.doc');
  });
});

describe('extractFileText (.doc best-effort + unknown)', () => {
  it('pulls printable runs from a fake legacy .doc and warns', async () => {
    // Simulate a binary .doc: ASCII words separated by NUL bytes/control chars.
    const parts = ['Jane Doe', 'Senior Engineer', 'Built scalable systems'];
    const bytes: number[] = [];
    for (const p of parts) {
      for (const c of p) bytes.push(c.charCodeAt(0));
      bytes.push(0, 0, 0); // separators
    }
    const res = await extractFileText(file('resume.doc', new Uint8Array(bytes)));
    expect(res.kind).toBe('doc');
    expect(res.warning).toBeTruthy();
    expect(res.text).toContain('Jane Doe');
    expect(res.text).toContain('Senior Engineer');
  });

  it('reads plain text for unknown types', async () => {
    const res = await extractFileText(file('notes.txt', 'hello world résumé'));
    expect(res.kind).toBe('unknown');
    expect(res.text).toContain('hello world');
  });
});

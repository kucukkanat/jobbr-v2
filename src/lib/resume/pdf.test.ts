import { describe, it, expect } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { renderResumePdf, sanitizePdfText } from './pdf';
import type { ResumeContent } from '@/lib/domain/types';

function sample(overrides: Partial<ResumeContent> = {}): ResumeContent {
  return {
    name: 'Ada Lovelace',
    headline: 'Engineer',
    contactLine: 'ada@x.com • London',
    summary: 'A concise professional summary.',
    experiences: [
      {
        id: 'w1',
        title: 'Engineer',
        company: 'Acme',
        location: 'London',
        dates: '2020-01 – Present',
        bullets: ['Shipped a thing', 'Did another'],
      },
    ],
    education: ['BSc Computer Science, Oxford'],
    skills: ['TypeScript', 'Rust'],
    ...overrides,
  };
}

describe('sanitizePdfText', () => {
  it('keeps Latin-1 accents verbatim', () => {
    expect(sanitizePdfText('José Düsseldorf naïve')).toBe('José Düsseldorf naïve');
  });

  it('transliterates Turkish letters to an ASCII approximation', () => {
    expect(sanitizePdfText('Şahin Iğdır')).toBe('Sahin Igdir');
    expect(sanitizePdfText('İstanbul ılık')).toBe('Istanbul ilik');
  });

  it('folds smart punctuation to ASCII', () => {
    expect(sanitizePdfText('“quote” — it’s 2020–2021 … • x')).toBe('"quote" - it\'s 2020-2021 ... - x');
  });

  it('drops glyphs with no renderable base (e.g. emoji, CJK), leaving surrounding spaces', () => {
    // The stray spaces are harmless — the renderer's word-wrap collapses them.
    expect(sanitizePdfText('hi 🎉 世界 there')).toBe('hi   there');
  });

  it('preserves newlines for downstream wrapping', () => {
    expect(sanitizePdfText('a\nb')).toBe('a\nb');
  });
});

describe('renderResumePdf', () => {
  it('produces a loadable single-page PDF for a normal résumé', async () => {
    const bytes = await renderResumePdf(sample());
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getTitle()).toContain('Ada Lovelace');
  });

  it('paginates when content overflows a page', async () => {
    const many = Array.from({ length: 12 }, (_, i) => ({
      id: `w${i}`,
      title: `Role ${i}`,
      company: 'Company',
      location: '',
      dates: '2020 – 2021',
      bullets: Array.from({ length: 6 }, (_, j) => `Bullet ${i}.${j} ${'word '.repeat(20)}`),
    }));
    const doc = await PDFDocument.load(await renderResumePdf(sample({ experiences: many })));
    expect(doc.getPageCount()).toBeGreaterThan(1);
  });

  it('renders an essentially empty résumé without throwing', async () => {
    const bytes = await renderResumePdf({
      name: '',
      headline: '',
      contactLine: '',
      summary: '',
      experiences: [],
      education: [],
      skills: [],
    });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
  });

  it('does not throw on non-WinAnsi names and very long unbreakable tokens', async () => {
    const content = sample({
      name: 'Şükrü 世界',
      summary: 'x'.repeat(500), // single token wider than the content box
    });
    const doc = await PDFDocument.load(await renderResumePdf(content));
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
  });
});

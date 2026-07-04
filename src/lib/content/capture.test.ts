import { describe, it, expect } from 'vitest';
import { capturePosting } from './capture';

function doc(html: string): Document {
  return new DOMParser().parseFromString(`<!doctype html><html><head></head><body>${html}</body></html>`, 'text/html');
}

describe('capturePosting', () => {
  it('prefers JSON-LD JobPosting data', () => {
    const ld = {
      '@type': 'JobPosting',
      title: 'Staff Engineer',
      hiringOrganization: { name: 'Acme' },
      jobLocation: { address: { addressLocality: 'Berlin' } },
      description: '<p>Build <b>great</b> things</p>',
    };
    const d = doc(`<script type="application/ld+json">${JSON.stringify(ld)}</script>`);
    const p = capturePosting(d, 'https://acme.com/jobs/1');
    expect(p.title).toBe('Staff Engineer');
    expect(p.company).toBe('Acme');
    expect(p.location).toBe('Berlin');
    expect(p.jdText).toContain('Build');
    expect(p.jdText).not.toContain('<b>');
  });

  it('falls back to og: meta and densest text', () => {
    const d = doc(`
      <meta property="og:title" content="Backend Dev" />
      <meta property="og:site_name" content="Globex" />
      <main>${'A meaningful and reasonably long job description block. '.repeat(20)}</main>
      <div>short</div>`);
    const p = capturePosting(d, 'https://globex.com/careers/9');
    expect(p.title).toBe('Backend Dev');
    expect(p.company).toBe('Globex');
    expect(p.jdText.length).toBeGreaterThan(100);
  });

  it('derives a brand from the host when nothing else is present', () => {
    const d = doc('<p>hello</p>');
    const p = capturePosting(d, 'https://careers.example.org/x');
    expect(p.company.toLowerCase()).toContain('careers');
    expect(p.sourceUrl).toBe('https://careers.example.org/x');
  });

  it('ignores malformed JSON-LD without throwing', () => {
    const d = doc('<script type="application/ld+json">{ not json </script><title>Role | Co</title>');
    const p = capturePosting(d, 'https://x.com');
    expect(p.title).toBe('Role'); // cleaned title suffix
  });
});

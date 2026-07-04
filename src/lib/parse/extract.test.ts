import { describe, it, expect } from 'vitest';
import {
  htmlToText,
  richText,
  densestText,
  stripChrome,
  linkDensity,
  meta,
  jsonLdJobPostings,
  fromJsonLd,
  embeddedAssignment,
  balancedObject,
  longestHtmlString,
  toIso,
  normalizeEmploymentType,
} from './extract';

function doc(html: string): Document {
  return new DOMParser().parseFromString(`<!doctype html><html><head></head><body>${html}</body></html>`, 'text/html');
}

describe('htmlToText', () => {
  it('decodes entities and strips tags', () => {
    expect(htmlToText('<p>Build <b>great</b> &amp; fast</p>')).toBe('Build great & fast');
  });

  it('preserves block/list/<br> boundaries as newlines instead of a run-on line', () => {
    const html = '<p>About the role</p><ul><li>Own the API</li><li>Ship fast</li></ul><p>Line one<br>Line two</p>';
    expect(htmlToText(html)).toBe('About the role\nOwn the API\nShip fast\nLine one\nLine two');
  });

  it('keeps inline elements on the same line and collapses inner whitespace', () => {
    expect(htmlToText('<p>Senior   <b>Backend</b>\n  Engineer</p>')).toBe('Senior Backend Engineer');
  });
});

describe('richText', () => {
  it('returns the first matching element as block-aware, newline-preserving text', () => {
    const d = doc('<div class="jd"><p>Requirements</p><ul><li>TypeScript</li><li>Rust</li></ul></div>');
    expect(richText(d, ['.missing', '.jd'])).toBe('Requirements\nTypeScript\nRust');
    expect(richText(d, ['.none'])).toBe('');
  });

  it('strips chrome nested inside the matched container (apply buttons, share bars, similar jobs)', () => {
    const d = doc(
      `<div class="jd">
         <p>Own the API and mentor engineers.</p>
         <button>Apply now</button>
         <div class="social-share"><a href="#">Tweet</a><a href="#">Share</a></div>
         <aside class="similar-jobs"><a href="#">Frontend Engineer</a><a href="#">Data Scientist</a></aside>
       </div>`,
    );
    const t = richText(d, ['.jd']);
    expect(t).toBe('Own the API and mentor engineers.');
    expect(t).not.toContain('Apply now');
    expect(t).not.toContain('Frontend Engineer');
  });
});

describe('stripChrome', () => {
  it('removes structural chrome, landmark roles, and boilerplate-classed blocks', () => {
    const d = doc(
      `<div id="root">
         <nav>menu</nav>
         <div role="complementary">aside content</div>
         <section class="cookie-banner">accept cookies</section>
         <section class="job-recommendations">people also viewed</section>
         <p>Real description text.</p>
       </div>`,
    );
    const root = d.getElementById('root')!;
    stripChrome(root);
    const text = root.textContent ?? '';
    expect(text).toContain('Real description text.');
    expect(text).not.toContain('menu');
    expect(text).not.toContain('aside content');
    expect(text).not.toContain('accept cookies');
    expect(text).not.toContain('people also viewed');
  });

  it('never removes the root itself, even when its own class looks chrome-ish', () => {
    const d = doc('<div class="similar-jobs-wrapper" id="root"><p>Kept.</p></div>');
    const root = d.getElementById('root')!;
    stripChrome(root);
    expect(root.textContent).toBe('Kept.');
  });

  it('preserves JD section wrappers/headings that merely resemble chrome tokens', () => {
    // `show-more-less` and `description` must survive — the regex is word-bounded.
    const d = doc(
      '<div id="root"><div class="show-more-less-html__markup"><h3 class="jd-description">Responsibilities</h3><p>Ship.</p></div></div>',
    );
    const root = d.getElementById('root')!;
    stripChrome(root);
    expect(root.textContent).toContain('Responsibilities');
    expect(root.textContent).toContain('Ship.');
  });
});

describe('linkDensity', () => {
  it('is ~0 for prose and high for link lists', () => {
    const prose = doc('<div id="root"><p>A long paragraph of description text with no links at all here.</p></div>').getElementById(
      'root',
    )!;
    const nav = doc('<div id="root"><a href="#">Home</a><a href="#">Jobs</a><a href="#">About</a></div>').getElementById('root')!;
    expect(linkDensity(prose)).toBeLessThan(0.1);
    expect(linkDensity(nav)).toBeGreaterThan(0.9);
    expect(linkDensity(doc('<div id="root"></div>').getElementById('root')!)).toBe(1);
  });
});

describe('densestText', () => {
  it('returns the JD, not the contaminated wrapper that surrounds it', () => {
    const d = doc(
      `<nav>Home Jobs Companies Sign in Post a job For employers</nav>
       <main>
         <div class="job-wrapper">
           <div class="description"><p>We need a Senior Backend Engineer to own our payments platform and mentor the team.</p></div>
           <aside class="similar-jobs">Similar jobs: Frontend at Foo, Data Scientist at Bar, DevOps at Baz.</aside>
         </div>
       </main>
       <footer><a href="#">About</a><a href="#">Terms</a><a href="#">Privacy</a><a href="#">Cookies</a></footer>`,
    );
    const t = densestText(d);
    expect(t).toContain('payments platform');
    expect(t).not.toContain('Similar jobs');
    expect(t).not.toContain('Home Jobs Companies');
    expect(t).not.toContain('Privacy');
  });

  it('prefers a prose block over a longer but link-dense one', () => {
    const linkList = Array.from({ length: 40 }, (_, i) => `<a href="#">Some job posting number ${i}</a>`).join('');
    const d = doc(
      `<section class="menu">${linkList}</section>
       <section class="body"><p>${'Design resilient distributed systems and own reliability end to end. '.repeat(4)}</p></section>`,
    );
    const t = densestText(d);
    expect(t).toContain('resilient distributed systems');
    expect(t).not.toContain('Some job posting number');
  });
});

describe('meta', () => {
  it('reads og/meta by candidate list', () => {
    const d = doc('<meta property="og:title" content="X" /><meta name="description" content="Y" />');
    expect(meta(d, ['og:title'])).toBe('X');
    expect(meta(d, ['description'])).toBe('Y');
    expect(meta(d, ['missing'])).toBe('');
  });
});

describe('jsonLdJobPostings + fromJsonLd', () => {
  it('finds JobPosting in @graph and maps fields', () => {
    const ld = {
      '@graph': [
        { '@type': 'WebPage' },
        {
          '@type': 'JobPosting',
          title: 'Engineer',
          hiringOrganization: { name: 'Acme' },
          jobLocation: { address: { addressLocality: 'Berlin', addressCountry: 'DE' } },
          description: '<p>Do stuff</p>',
          employmentType: 'FULL_TIME',
          datePosted: '2024-01-02',
        },
      ],
    };
    const d = doc(`<script type="application/ld+json">${JSON.stringify(ld)}</script>`);
    const posts = jsonLdJobPostings(d);
    expect(posts).toHaveLength(1);
    const m = fromJsonLd(posts[0]!, d);
    expect(m.title).toBe('Engineer');
    expect(m.company).toBe('Acme');
    expect(m.location).toBe('Berlin, DE');
    expect(m.description).toBe('Do stuff');
    expect(m.employmentType).toBe('Full Time');
    expect(m.postedAt).toBe('2024-01-02');
  });

  it('tolerates malformed JSON-LD', () => {
    const d = doc('<script type="application/ld+json">{bad</script>');
    expect(jsonLdJobPostings(d)).toHaveLength(0);
  });
});

describe('embeddedAssignment + balancedObject', () => {
  it('extracts a JSON object assigned in a script', () => {
    const d = doc(`<script>window._initialData = {"a":1,"b":{"c":"}{"}};</script>`);
    expect(embeddedAssignment(d, '_initialData')).toEqual({ a: 1, b: { c: '}{' } });
  });
  it('returns null when marker absent', () => {
    const d = doc('<script>var x = 1;</script>');
    expect(embeddedAssignment(d, '__nope__')).toBeNull();
  });
  it('balancedObject honours strings/escapes', () => {
    const src = 'x = {"k":"a\\"}b"} ;';
    expect(balancedObject(src, src.indexOf('{'))).toBe('{"k":"a\\"}b"}');
  });
});

describe('longestHtmlString', () => {
  it('finds the longest HTML-ish string deep in an object', () => {
    const obj = { a: 'short', b: { c: '<p>' + 'x'.repeat(50) + '</p>' } };
    expect(longestHtmlString(obj, 10)).toContain('<p>');
  });
});

describe('toIso', () => {
  it('handles epoch ms, epoch s, and ISO', () => {
    expect(toIso(1_700_000_000_000)).toBe(new Date(1_700_000_000_000).toISOString());
    expect(toIso(1_700_000_000)).toBe(new Date(1_700_000_000_000).toISOString());
    expect(toIso('2024-01-02')).toBe(new Date('2024-01-02').toISOString());
    expect(toIso(null)).toBeNull();
  });
});

describe('normalizeEmploymentType', () => {
  it('humanizes tokens and joins arrays', () => {
    expect(normalizeEmploymentType('FULL_TIME')).toBe('Full Time');
    expect(normalizeEmploymentType(['FULL_TIME', 'CONTRACTOR'])).toBe('Full Time, Contractor');
    expect(normalizeEmploymentType(undefined)).toBeNull();
  });
});

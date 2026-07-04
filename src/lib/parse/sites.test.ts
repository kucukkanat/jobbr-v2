import { describe, it, expect } from 'vitest';
import { parsePage } from './sites';

function doc(html: string): Document {
  return new DOMParser().parseFromString(`<!doctype html><html><head>${head(html)}</head><body>${body(html)}</body></html>`, 'text/html');
}
// Allow tests to put <title>/<script> in head via a marker split.
function head(html: string): string {
  return html.includes('<!--HEAD-->') ? (html.split('<!--HEAD-->')[1]?.split('<!--/HEAD-->')[0] ?? '') : '';
}
function body(html: string): string {
  return html.includes('<!--HEAD-->') ? (html.split('<!--/HEAD-->')[1] ?? '') : html;
}

describe('parsePage — JSON-LD generic', () => {
  it('parses a generic site via JSON-LD JobPosting', () => {
    const ld = {
      '@type': 'JobPosting',
      title: 'Data Scientist',
      hiringOrganization: { name: 'Globex' },
      jobLocation: { address: { addressLocality: 'NYC' } },
      description: '<p>' + 'Analyse '.repeat(20) + '</p>',
    };
    const d = doc(`<script type="application/ld+json">${JSON.stringify(ld)}</script>`);
    const job = parsePage(d, 'https://careers.globex.com/jobs/42');
    expect(job.title).toBe('Data Scientist');
    expect(job.company).toBe('Globex');
    expect(job.location).toBe('NYC');
    expect(job.description).toContain('Analyse');
  });
});

describe('parsePage — Lever', () => {
  it('parses Lever DOM + title-derived company', () => {
    const d = doc(
      `<!--HEAD--><title>Acme Corp - Senior Engineer</title><!--/HEAD-->
       <div class="posting-page">
         <div class="posting-headline"><h2>Senior Engineer</h2></div>
         <div class="posting-categories"><div class="location">Remote</div><div class="commitment">Full Time</div></div>
         <div class="section-wrapper page-full-width">${'We are hiring a senior engineer to build things. '.repeat(10)}</div>
       </div>`,
    );
    const job = parsePage(d, 'https://jobs.lever.co/acme/uuid-123');
    expect(job.source).toBe('lever');
    expect(job.title).toBe('Senior Engineer');
    expect(job.location).toBe('Remote');
    expect(job.employmentType).toBe('Full Time');
    expect(job.company).toBe('Acme Corp');
    expect(job.description).toContain('senior engineer');
  });
});

describe('parsePage — Greenhouse', () => {
  it('parses Greenhouse via __remixContext + DOM', () => {
    const remix = { state: { post: { content: '<p>' + 'Join our team to do great work. '.repeat(15) + '</p>' } } };
    const d = doc(
      `<!--HEAD--><title>Job Application for Platform Engineer at Stripe</title><!--/HEAD-->
       <script>window.__remixContext = ${JSON.stringify(remix)};</script>
       <div class="job__title"><h1>Platform Engineer</h1></div>
       <div class="job__location"><div>San Francisco</div></div>`,
    );
    const job = parsePage(d, 'https://boards.greenhouse.io/stripe/jobs/999');
    expect(job.source).toBe('greenhouse');
    expect(job.title).toBe('Platform Engineer');
    expect(job.company).toBe('Stripe');
    expect(job.description).toContain('great work');
  });
});

describe('parsePage — Indeed', () => {
  it('parses Indeed via embedded _initialData', () => {
    const initial = {
      jobInfoWrapperModel: {
        jobInfoModel: {
          jobInfoHeaderModel: { jobTitle: 'Backend Developer', companyName: 'Initech', formattedLocation: 'Austin, TX' },
          sanitizedJobDescription: { content: '<p>' + 'Write APIs and own reliability. '.repeat(12) + '</p>' },
        },
      },
    };
    const d = doc(`<script>window._initialData = ${JSON.stringify(initial)};</script>`);
    const job = parsePage(d, 'https://www.indeed.com/viewjob?jk=abc');
    expect(job.source).toBe('indeed');
    expect(job.title).toBe('Backend Developer');
    expect(job.company).toBe('Initech');
    expect(job.location).toBe('Austin, TX');
    expect(job.description).toContain('Write APIs');
  });
});

describe('parsePage — LinkedIn', () => {
  it('parses a LinkedIn job detail page (authenticated SPA /jobs/view/)', () => {
    const d = doc(
      `<!--HEAD--><title>Software Engineer | Acme Corp | LinkedIn</title>
       <meta property="og:site_name" content="LinkedIn" /><!--/HEAD-->
       <div class="jobs-unified-top-card__job-title"><h1>Software Engineer</h1></div>
       <div class="jobs-unified-top-card__company-name"><a>Acme Corp</a></div>
       <div class="jobs-unified-top-card__primary-description"><span>San Francisco</span></div>
       <div id="job-details">${'Build scalable backend systems. '.repeat(15)}</div>`,
    );
    const job = parsePage(d, 'https://www.linkedin.com/jobs/view/1234567890/');
    expect(job.source).toBe('linkedin');
    expect(job.title).toBe('Software Engineer');
    expect(job.company).toBe('Acme Corp');
    expect(job.location).toBe('San Francisco');
    expect(job.description).toContain('backend systems');
  });

  it('parses a LinkedIn job via currentJobId query param (collections/search SPA)', () => {
    const d = doc(
      `<!--HEAD--><title>Backend Engineer | Stripe | LinkedIn</title>
       <meta property="og:site_name" content="LinkedIn" /><!--/HEAD-->
       <div class="jobs-unified-top-card__job-title"><h1>Backend Engineer</h1></div>
       <div class="jobs-unified-top-card__company-name"><a>Stripe</a></div>
       <div id="job-details">${'Design and build distributed payment infrastructure. '.repeat(10)}</div>`,
    );
    const job = parsePage(d, 'https://www.linkedin.com/jobs/collections/recommended/?currentJobId=4404689633');
    expect(job.source).toBe('linkedin');
    expect(job.title).toBe('Backend Engineer');
    expect(job.company).toBe('Stripe');
    expect(job.description).toContain('payment infrastructure');
  });

  it('does not pick up page section headings on LinkedIn non-job pages', () => {
    const d = doc(
      `<!--HEAD--><title>Jobs | LinkedIn</title>
       <meta property="og:site_name" content="LinkedIn" /><!--/HEAD-->
       <h1>Top job picks for you</h1>
       <main>Browse recommended jobs and apply today.</main>`,
    );
    const job = parsePage(d, 'https://www.linkedin.com/jobs/');
    expect(job.title).not.toBe('Top job picks for you');
    expect(job.company).toBe('');
  });
});

describe('parsePage — generic fallback', () => {
  it('falls back to OG + densest text when no JSON-LD/adapter', () => {
    const d = doc(
      `<!--HEAD--><meta property="og:title" content="Product Manager | Hooli" /><meta property="og:site_name" content="Hooli" /><!--/HEAD-->
       <main>${'Own the product roadmap and work with engineering. '.repeat(20)}</main>`,
    );
    const job = parsePage(d, 'https://hooli.com/careers/pm');
    expect(job.title).toBe('Product Manager');
    expect(job.company).toBe('Hooli');
    expect(job.description).toContain('roadmap');
  });

  it('does not carry page chrome (nav / similar jobs / footer) into the saved description', () => {
    const d = doc(
      `<nav class="site-nav">Home Jobs Companies Salaries Sign in Post a job For employers</nav>
       <main>
         <div class="job-wrapper">
           <h1>Senior Backend Engineer</h1>
           <div class="description">
             <p>${'We are looking for a Senior Backend Engineer to own our payments platform. '.repeat(6)}</p>
           </div>
           <aside class="similar-jobs">
             Similar jobs you may like: Frontend Engineer at Foo, Data Scientist at Bar, DevOps Engineer at Baz.
           </aside>
         </div>
       </main>
       <div class="cookie-banner">We use cookies to improve your experience. Accept all. Manage preferences.</div>
       <footer>About Careers Press Blog Terms Privacy Cookie policy © 2026 JobSite Inc.</footer>`,
    );
    const job = parsePage(d, 'https://jobs.example.com/senior-backend-engineer');
    expect(job.description).toContain('payments platform');
    expect(job.description).not.toContain('Similar jobs you may like');
    expect(job.description).not.toContain('Data Scientist at Bar');
    expect(job.description).not.toContain('We use cookies');
    expect(job.description).not.toContain('Home Jobs Companies');
    expect(job.description).not.toContain('Privacy');
  });
});

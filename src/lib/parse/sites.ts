/**
 * Per-site programmatic parsers (PRD §8.2 adapter architecture), built from the
 * deep-research findings on LinkedIn, Indeed, Glassdoor, Greenhouse, and Lever.
 *
 * Strategy per the research: structured JSON first (JSON-LD, then embedded
 * <script> state), DOM selectors last, OG/title as backfill. Each adapter
 * returns a Partial<ParsedJob>; `parsePage` layers JSON-LD → adapter → generic
 * fallbacks, taking the first non-empty value per field.
 */

import { emptyParsedJob, type ParsedJob } from './types';
import {
  jsonLdJobPostings,
  fromJsonLd,
  meta,
  text,
  richText,
  htmlToText,
  embeddedAssignment,
  longestHtmlString,
  densestText,
  normalizeEmploymentType,
  toIso,
} from './extract';

type Partial2 = Partial<Omit<ParsedJob, 'sourceUrl' | 'source'>>;

interface SiteAdapter {
  id: string;
  match: (host: string) => boolean;
  parse: (doc: Document, url: string) => Partial2;
}

// --- LinkedIn ---------------------------------------------------------------
const linkedin: SiteAdapter = {
  id: 'linkedin',
  match: (h) => h.includes('linkedin.com'),
  parse: (doc, url) => {
    // Only extract on actual job-detail pages; bare listing/collection pages with
    // no job selected would produce false-positive titles/companies.
    // A specific job is active when the path contains /jobs/view/ OR the URL
    // carries a currentJobId query parameter (used by search & collections SPAs).
    const isJobPage = /\/jobs\/view\//i.test(url) || /[?&]currentJobId=/i.test(url);
    if (!isJobPage) return {};
    return {
      title: text(doc, [
        '.top-card-layout__title',
        '[class*="job-details-jobs-unified-top-card__job-title"]',
        '.jobs-unified-top-card__job-title h1',
        '.jobs-unified-top-card__job-title a',
      ]),
      company: text(doc, [
        'a.topcard__org-name-link',
        '.topcard__flavor a',
        '[class*="job-details-jobs-unified-top-card__company-name"]',
        '.jobs-unified-top-card__company-name a',
        '.jobs-unified-top-card__company-name',
      ]),
      location: text(doc, [
        '.topcard__flavor--bullet',
        '[class*="job-details-jobs-unified-top-card__primary-description"] span',
        '.jobs-unified-top-card__primary-description span',
      ]),
      description: richText(doc, [
        '.show-more-less-html__markup',
        '#job-details',
        '.jobs-description__content',
        '.jobs-description-content__text',
      ]),
      employmentType: criteria(doc, 'employment type'),
      postedAt: toIso(text(doc, ['.posted-time-ago__text'])) ?? undefined,
    };
  },
};

/** LinkedIn guest "job criteria" key→value list. */
function criteria(doc: Document, key: string): string | undefined {
  for (const li of Array.from(doc.querySelectorAll('li.description__job-criteria-item'))) {
    const sub = li.querySelector('.description__job-criteria-subheader')?.textContent?.toLowerCase() ?? '';
    if (sub.includes(key))
      return normalizeEmploymentType(li.querySelector('.description__job-criteria-text')?.textContent?.trim()) ?? undefined;
  }
  return undefined;
}

// --- Indeed -----------------------------------------------------------------
const indeed: SiteAdapter = {
  id: 'indeed',
  match: (h) => h.includes('indeed.'),
  parse: (doc) => {
    const out: Partial2 = {};
    const data = embeddedAssignment(doc, '_initialData') as Record<string, unknown> | null;
    const header = dig(data, ['jobInfoWrapperModel', 'jobInfoModel', 'jobInfoHeaderModel']) as Record<string, unknown> | null;
    const descNode = dig(data, ['jobInfoWrapperModel', 'jobInfoModel', 'sanitizedJobDescription']) as Record<string, unknown> | null;
    if (header) {
      out.title = str(header['jobTitle']);
      out.company = str(header['companyName']);
      out.location = str(header['formattedLocation']);
    }
    if (descNode && typeof descNode['content'] === 'string') out.description = htmlToText(descNode['content'], doc);
    // DOM fallbacks (id/data-testid only — Indeed classes are build-hashed).
    out.title ||= text(doc, [
      'h1.jobsearch-JobInfoHeader-title',
      '[data-testid="jobsearch-JobInfoHeader-title"]',
      '[data-testid="simpler-jobTitle"]',
    ]);
    out.company ||= text(doc, ['[data-testid="inlineHeader-companyName"]', '[data-company-name="true"]']);
    out.location ||= text(doc, ['[data-testid="inlineHeader-companyLocation"]', '[data-testid="job-location"]']);
    out.description ||= richText(doc, ['#jobDescriptionText']);
    const sal = text(doc, ['#salaryInfoAndJobType']);
    if (sal) out.salary = sal;
    return out;
  },
};

// --- Glassdoor --------------------------------------------------------------
const glassdoor: SiteAdapter = {
  id: 'glassdoor',
  match: (h) => h.includes('glassdoor.'),
  parse: (doc) => ({
    title: text(doc, ['[data-test="job-title"]']),
    company: text(doc, ['[data-test="employer-name"]']),
    location: text(doc, ['[data-test="location"]']),
    salary: text(doc, ['[data-test="detailSalary"]']) || undefined,
    description: richText(doc, ['[class*="JobDetails_jobDescription"]', '#JobDescriptionContainer']),
  }),
};

// --- Greenhouse -------------------------------------------------------------
const greenhouse: SiteAdapter = {
  id: 'greenhouse',
  match: (h) => h.includes('greenhouse.io') || h.includes('boards.greenhouse'),
  parse: (doc) => {
    const out: Partial2 = {};
    // New Remix layout embeds posting JSON in window.__remixContext.
    const ctx = embeddedAssignment(doc, '__remixContext');
    if (ctx) {
      const html = longestHtmlString(ctx);
      if (html) out.description = htmlToText(html, doc);
    }
    out.title ||= text(doc, ['.job__title h1', 'h1.app-title', 'h1']);
    out.location ||= text(doc, ['.job__location', '.location']);
    out.description ||= richText(doc, ['.job__description', '#content', '.body']);
    out.company ||= companyFromTitle(doc, /\bat\s+(.+?)\s*$/i);
    return out;
  },
};

// --- Lever ------------------------------------------------------------------
const lever: SiteAdapter = {
  id: 'lever',
  match: (h) => h.includes('lever.co'),
  parse: (doc) => ({
    title: text(doc, ['.posting-headline h2', 'h2']),
    location: text(doc, ['.posting-categories .location', '.location']),
    employmentType: normalizeEmploymentType(text(doc, ['.posting-categories .commitment', '.commitment'])) ?? undefined,
    description: richText(doc, ['.section-wrapper.page-full-width', 'div.content', '[data-qa="job-description"]']),
    company: companyFromTitle(doc, /^(.+?)\s+-\s+/),
  }),
};

const ADAPTERS: SiteAdapter[] = [linkedin, indeed, glassdoor, greenhouse, lever];

// --- Orchestration ----------------------------------------------------------

/** Parse the current page into a ParsedJob using the best available signals. */
export function parsePage(doc: Document = document, url: string = location.href): ParsedJob {
  const host = hostOf(url);
  const adapter = ADAPTERS.find((a) => a.match(host));

  // 1) JSON-LD JobPosting — the most stable signal where present.
  const postings = jsonLdJobPostings(doc);
  const ld: Partial2 = postings[0] ? fromJsonLd(postings[0], doc) : {};

  // 2) Site adapter (DOM + embedded state).
  let site: Partial2 = {};
  try {
    site = adapter?.parse(doc, url) ?? {};
  } catch {
    // A site's DOM may have changed — never let one adapter break the parse.
    site = {};
  }

  // 3) Generic fallbacks (OG / <title> / densest text).
  const ogTitle = cleanTitle(meta(doc, ['og:title', 'twitter:title']) || doc.title);
  const ogCompany = meta(doc, ['og:site_name']);
  const ogDesc = meta(doc, ['og:description']);

  const job = emptyParsedJob(url, adapter?.id ?? 'generic');
  job.title = first(ld.title, site.title, ogTitle);
  // For known site adapters og:site_name and brandFromHost return the platform
  // name ("LinkedIn", "Indeed", "Boards", etc.), not the employer — only use
  // those as company fallbacks on unknown/generic sites.
  job.company = first(ld.company, site.company, ...(adapter ? [] : [ogCompany, brandFromHost(host)]));
  job.location = first(ld.location, site.location);
  job.description = first(ld.description, site.description, longText(ogDesc), densestText(doc)).slice(0, 14_000);
  job.salary = firstOrNull(ld.salary, site.salary);
  job.employmentType = firstOrNull(ld.employmentType, site.employmentType);
  job.postedAt = firstOrNull(ld.postedAt, site.postedAt);
  return job;
}

// --- helpers ----------------------------------------------------------------

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function dig(obj: unknown, path: string[]): unknown {
  return path.reduce<unknown>((acc, k) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[k] : undefined), obj);
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

function first(...vals: Array<string | undefined>): string {
  for (const v of vals) if (v && v.trim()) return v.trim();
  return '';
}
function firstOrNull(...vals: Array<string | null | undefined>): string | null {
  for (const v of vals) if (v && v.trim()) return v.trim();
  return null;
}
function longText(s: string): string {
  return s && s.length > 60 ? s : '';
}

function cleanTitle(title: string): string {
  // Trim "Job Title | Company" / "Job Title - Company" / "Company hiring X" noise.
  const hiring = title.match(/^(.+?)\s+hiring\s+(.+?)\s+in\s+/i);
  if (hiring?.[2]) return hiring[2].trim();
  return title.split(/[|–]/)[0]?.trim() ?? title.trim();
}

function companyFromTitle(doc: Document, re: RegExp): string {
  const m = doc.title.match(re);
  return m?.[1]?.trim() ?? '';
}

function brandFromHost(host: string): string {
  const base = host.split('.')[0] ?? host;
  return base ? base.charAt(0).toUpperCase() + base.slice(1) : '';
}

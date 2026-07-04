/**
 * Page capture (PRD §8.1). Extracts a job posting's company, title, location,
 * and JD text from the current page so the tracker card lands pre-filled.
 *
 * Backed by the programmatic site parsers (lib/parse) — JSON-LD → per-site
 * adapter → OG/densest-text fallback. Best-effort and DOM-only; the user always
 * reviews before saving.
 */

import { parsePage } from '@/lib/parse/sites';
import type { ParsedJob } from '@/lib/parse/types';

export interface CapturedPosting {
  company: string;
  title: string;
  location: string;
  jdText: string;
  sourceUrl: string;
}

export function capturePosting(doc: Document = document, url: string = location.href): CapturedPosting {
  return toCaptured(parsePage(doc, url));
}

/** Full programmatic parse (richer than CapturedPosting — includes salary etc.). */
export function parseJob(doc: Document = document, url: string = location.href): ParsedJob {
  return parsePage(doc, url);
}

export function toCaptured(job: ParsedJob): CapturedPosting {
  return { company: job.company, title: job.title, location: job.location, jdText: job.description, sourceUrl: job.sourceUrl };
}

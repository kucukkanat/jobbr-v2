/** A parsed job posting — the richer structured result of programmatic parsing. */
export interface ParsedJob {
  title: string;
  company: string;
  location: string;
  description: string; // plain text (HTML stripped)
  salary: string | null;
  employmentType: string | null;
  postedAt: string | null; // ISO if we could normalise it
  sourceUrl: string;
  /** Which adapter produced this (for transparency / debugging). */
  source: string;
}

export function emptyParsedJob(sourceUrl: string, source = 'generic'): ParsedJob {
  return { title: '', company: '', location: '', description: '', salary: null, employmentType: null, postedAt: null, sourceUrl, source };
}

/** A parsed job is "useful" if we got at least a title or a description. */
export function isUseful(job: ParsedJob): boolean {
  return job.title.trim().length > 0 || job.description.trim().length > 50;
}

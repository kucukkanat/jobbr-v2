import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { CopilotDB, __setDb } from '@/lib/storage/db';
import { applicationRepo } from '@/lib/storage/repos';
import { addOrFindPosting, normalizeSourceUrl } from './tracker';
import type { CapturedPosting } from '@/lib/content/capture';

let counter = 0;

beforeEach(() => {
  __setDb(new CopilotDB(`tracker-jobs-${counter++}`));
});

afterEach(() => {
  __setDb(null);
});

const posting = (sourceUrl: string): CapturedPosting => ({
  company: 'Acme',
  title: 'Platform Engineer',
  location: 'Remote',
  jdText: 'Build systems.',
  sourceUrl,
});

describe('tracker job helpers', () => {
  it('normalizes source URLs for duplicate detection', () => {
    expect(normalizeSourceUrl('https://example.com/jobs/123/#apply')).toBe('https://example.com/jobs/123');
    expect(normalizeSourceUrl(' https://example.com/jobs/123/ ')).toBe('https://example.com/jobs/123');
  });

  it('opens an existing tracked job instead of creating a duplicate for the same URL', async () => {
    const first = await addOrFindPosting(posting('https://example.com/jobs/123#top'));
    const second = await addOrFindPosting(posting('https://example.com/jobs/123#apply'));

    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.appId).toBe(first.appId);
    expect(await applicationRepo.list()).toHaveLength(1);
  });
});

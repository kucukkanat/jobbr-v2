/**
 * Canonical autofill field taxonomy + the resolver that turns a profile into
 * concrete fill values. Kept separate from DOM code so it unit-tests cleanly.
 */

import type { ResumeDocument } from '@/lib/domain/types';

/** Autofill draws from a résumé document (contact, links, work + EEO answers). */
export type AutofillSource = ResumeDocument;

export type FieldKey =
  | 'fullName'
  | 'firstName'
  | 'lastName'
  | 'email'
  | 'phone'
  | 'location'
  | 'city'
  | 'linkedin'
  | 'github'
  | 'portfolio'
  | 'website'
  | 'summary'
  | 'currentCompany'
  | 'currentTitle'
  | 'workAuthorization'
  | 'requiresSponsorship';

export const FIELD_LABELS: Record<FieldKey, string> = {
  fullName: 'Full name',
  firstName: 'First name',
  lastName: 'Last name',
  email: 'Email',
  phone: 'Phone',
  location: 'Location',
  city: 'City',
  linkedin: 'LinkedIn',
  github: 'GitHub',
  portfolio: 'Portfolio',
  website: 'Website',
  summary: 'Summary',
  currentCompany: 'Current company',
  currentTitle: 'Current title',
  workAuthorization: 'Work authorization',
  requiresSponsorship: 'Needs sponsorship',
};

function findLink(source: AutofillSource, kind: 'linkedin' | 'github' | 'portfolio' | 'website'): string {
  const links = source.links ?? [];
  const match = links.find((l) => {
    const hay = `${l.label} ${l.url}`.toLowerCase();
    if (kind === 'linkedin') return hay.includes('linkedin');
    if (kind === 'github') return hay.includes('github');
    if (kind === 'portfolio') return hay.includes('portfolio');
    return true; // website: first link
  });
  return match?.url ?? '';
}

function splitName(full: string): { first: string; last: string } {
  const parts = full.trim().split(/\s+/);
  if (parts.length <= 1) return { first: full.trim(), last: '' };
  return { first: parts[0] ?? '', last: parts.slice(1).join(' ') };
}

/** Resolve a single field value from the profile (empty string if unknown). */
export function resolveField(source: AutofillSource, key: FieldKey): string {
  const c = source.contact;
  const { first, last } = splitName(c.fullName);
  const current = source.work[0];
  switch (key) {
    case 'fullName':
      return c.fullName;
    case 'firstName':
      return first;
    case 'lastName':
      return last;
    case 'email':
      return c.email;
    case 'phone':
      return c.phone;
    case 'location':
      return c.location;
    case 'city':
      return c.location.split(',')[0]?.trim() ?? '';
    case 'linkedin':
      return findLink(source, 'linkedin');
    case 'github':
      return findLink(source, 'github');
    case 'portfolio':
      return findLink(source, 'portfolio');
    case 'website':
      return findLink(source, 'website');
    case 'summary':
      return source.summary;
    case 'currentCompany':
      return current?.company ?? '';
    case 'currentTitle':
      return current?.title ?? c.headline;
    case 'workAuthorization':
      return source.eeo.workAuthorization;
    case 'requiresSponsorship':
      return source.eeo.requiresSponsorship;
    default:
      return '';
  }
}

/** All field keys (useful for offering the model a closed vocabulary). */
export const ALL_FIELD_KEYS: FieldKey[] = Object.keys(FIELD_LABELS) as FieldKey[];

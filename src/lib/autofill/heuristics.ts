/**
 * Heuristic field mapping (PRD §8.2). Heuristics-first: autocomplete attrs,
 * <label for> association, name/id/placeholder/aria patterns. AI fallback only
 * when ambiguous (handled by the engine).
 *
 * These functions take plain descriptors (not live DOM nodes) so they are
 * pure and unit-testable; the DOM-reading adapter builds the descriptors.
 */

import type { FieldKey } from './fields';

export interface FieldDescriptor {
  /** A stable key the engine uses to address the element (e.g. its index). */
  ref: string;
  tag: 'input' | 'textarea' | 'select';
  type: string; // input type or 'textarea'/'select'
  name: string;
  id: string;
  autocomplete: string;
  placeholder: string;
  ariaLabel: string;
  label: string; // associated <label> text
  required: boolean;
}

/** Map the HTML autocomplete token to our field taxonomy where unambiguous. */
const AUTOCOMPLETE_MAP: Record<string, FieldKey> = {
  name: 'fullName',
  'given-name': 'firstName',
  'family-name': 'lastName',
  email: 'email',
  tel: 'phone',
  'tel-national': 'phone',
  'address-level2': 'city',
  url: 'website',
  organization: 'currentCompany',
  'organization-title': 'currentTitle',
};

interface Pattern {
  key: FieldKey;
  /** Ordered: more specific first so e.g. "first name" beats "name". */
  re: RegExp;
}

// Order matters — specific keys before generic. The first match wins.
const PATTERNS: Pattern[] = [
  { key: 'firstName', re: /\b(first[\s_-]?name|given[\s_-]?name|fname|forename)\b/i },
  { key: 'lastName', re: /\b(last[\s_-]?name|family[\s_-]?name|surname|lname)\b/i },
  { key: 'email', re: /\b(e[\s_-]?mail|email[\s_-]?address)\b/i },
  { key: 'phone', re: /\b(phone|mobile|tel(ephone)?|contact[\s_-]?number)\b/i },
  { key: 'linkedin', re: /\blinkedin\b/i },
  { key: 'github', re: /\b(github|git[\s_-]?hub)\b/i },
  { key: 'portfolio', re: /\b(portfolio|personal[\s_-]?site)\b/i },
  { key: 'website', re: /\b(website|web[\s_-]?site|url|homepage)\b/i },
  { key: 'currentCompany', re: /\b(current[\s_-]?(company|employer)|company|employer|organization)\b/i },
  { key: 'currentTitle', re: /\b(current[\s_-]?(title|role)|job[\s_-]?title|position|title)\b/i },
  { key: 'workAuthorization', re: /\b(work[\s_-]?authorization|authorized[\s_-]?to[\s_-]?work|eligib(le|ility))\b/i },
  { key: 'requiresSponsorship', re: /\b(sponsor(ship)?|visa[\s_-]?sponsor)\b/i },
  { key: 'city', re: /\b(city|town)\b/i },
  { key: 'location', re: /\b(location|address|where[\s_-]?(are|do)[\s_-]?you[\s_-]?(located|live))\b/i },
  { key: 'summary', re: /\b(summary|about[\s_-]?(you|yourself)|bio|cover[\s_-]?letter|why[\s_-]?(do[\s_-]?you|are[\s_-]?you))\b/i },
  { key: 'fullName', re: /\b(full[\s_-]?name|your[\s_-]?name|name)\b/i },
];

/** Confidence is coarse: 'high' (autocomplete) > 'medium' (label/name) > none. */
export interface MatchResult {
  key: FieldKey;
  confidence: 'high' | 'medium';
}

export function matchField(f: FieldDescriptor): MatchResult | null {
  // 1) autocomplete attribute — the strongest signal the page can give.
  const ac = f.autocomplete.toLowerCase().trim();
  const acKey = AUTOCOMPLETE_MAP[ac];
  if (acKey) return { key: acKey, confidence: 'high' };
  if (f.type === 'email') return { key: 'email', confidence: 'high' };
  if (f.type === 'tel') return { key: 'phone', confidence: 'high' };

  // 2) text signals — label, then name/id/placeholder/aria.
  const haystack = [f.label, f.ariaLabel, f.name, f.id, f.placeholder].join(' ').toLowerCase();
  for (const p of PATTERNS) {
    if (p.re.test(haystack)) return { key: p.key, confidence: 'medium' };
  }
  return null;
}

export interface MappedField {
  ref: string;
  key: FieldKey;
  confidence: 'high' | 'medium';
}

export interface MapOutcome {
  mapped: MappedField[];
  /** Descriptors we couldn't confidently map — candidates for the AI fallback. */
  ambiguous: FieldDescriptor[];
}

export function mapForm(fields: FieldDescriptor[]): MapOutcome {
  const mapped: MappedField[] = [];
  const ambiguous: FieldDescriptor[] = [];
  const used = new Set<FieldKey>();
  for (const f of fields) {
    const m = matchField(f);
    // Don't double-fill a key (e.g. two "name" boxes) — first wins; any later
    // match for a taken key (or no match at all) drops to the AI fallback.
    if (m && !used.has(m.key)) {
      used.add(m.key);
      mapped.push({ ref: f.ref, key: m.key, confidence: m.confidence });
    } else {
      ambiguous.push(f);
    }
  }
  return { mapped, ambiguous };
}

/** A "stripped" skeleton safe to send to the model — structure + labels only. */
export function stripSkeleton(
  fields: FieldDescriptor[],
): Array<Pick<FieldDescriptor, 'ref' | 'tag' | 'type' | 'label' | 'placeholder' | 'name'>> {
  return fields.map((f) => ({ ref: f.ref, tag: f.tag, type: f.type, label: f.label, placeholder: f.placeholder, name: f.name }));
}

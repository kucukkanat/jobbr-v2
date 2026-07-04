/**
 * Low-level, isolated-world-safe extraction helpers (informed by deep research
 * on the top job sites). Everything reads from the DOM the content script can
 * see — JSON-LD scripts, embedded-state <script> TEXT, OG/meta, <title>, and
 * DOM nodes — never from page `window.*` globals (unreachable from the isolated
 * world). All functions are pure (Document in → data out) so they unit-test.
 */

/** Block-level tags whose boundaries should surface as line breaks in extracted text. */
const BLOCK_TAGS = new Set([
  'ADDRESS',
  'ARTICLE',
  'ASIDE',
  'BLOCKQUOTE',
  'DD',
  'DIV',
  'DL',
  'DT',
  'FIELDSET',
  'FIGCAPTION',
  'FIGURE',
  'FOOTER',
  'FORM',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'HEADER',
  'HR',
  'LI',
  'MAIN',
  'NAV',
  'OL',
  'P',
  'PRE',
  'SECTION',
  'TABLE',
  'TR',
  'UL',
]);

/**
 * Text of a DOM node with block boundaries and `<br>` preserved as newlines, so a
 * JD's paragraphs and bullet lists survive extraction instead of collapsing into
 * one run-on line (which is what `Node.textContent` produces). Inline elements stay
 * on the same line; whitespace is tidied by `normalizeBlockText`.
 */
export function blockText(node: Node): string {
  let out = '';
  const walk = (n: Node): void => {
    for (const child of Array.from(n.childNodes)) {
      if (child.nodeType === 3 /* text */) {
        // Whitespace inside a text node is HTML-insignificant (the browser renders
        // it as a single space), so collapse it — only block boundaries and <br>,
        // added below, become real line breaks.
        out += (child.textContent ?? '').replace(/\s+/g, ' ');
        continue;
      }
      if (child.nodeType !== 1 /* element */) continue;
      const tag = (child as Element).tagName;
      if (tag === 'BR') {
        out += '\n';
        continue;
      }
      const block = BLOCK_TAGS.has(tag);
      if (block && out && !out.endsWith('\n')) out += '\n';
      walk(child);
      if (block && !out.endsWith('\n')) out += '\n';
    }
  };
  walk(node);
  return out;
}

/** Collapse intra-line whitespace and cap blank-line runs while keeping line breaks. */
export function normalizeBlockText(s: string): string {
  return s
    .replace(/[^\S\n]+/g, ' ') // collapse spaces/tabs/nbsp runs (\s covers nbsp), never newlines
    .replace(/ *\n */g, '\n') // drop spaces hugging a line break
    .replace(/\n{3,}/g, '\n\n') // at most one blank line between blocks
    .trim();
}

/** Decode HTML entities + strip tags → clean, line-break-preserving text. */
export function htmlToText(html: string, doc: Document = document): string {
  const el = doc.createElement('div');
  el.innerHTML = html;
  return normalizeBlockText(blockText(el));
}

/** Structural tags that are page chrome (or interactive widgets), never part of
 *  a job description. Removed before text extraction so nav/footer/apply forms
 *  don't leak into the JD. */
const CHROME_TAGS = new Set([
  'NAV',
  'HEADER',
  'FOOTER',
  'ASIDE',
  'FORM',
  'BUTTON',
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'SVG',
  'IFRAME',
  'TEMPLATE',
  'INPUT',
  'SELECT',
  'TEXTAREA',
  'DIALOG',
]);

/** ARIA landmark roles that mark non-content regions. */
const CHROME_ROLES = new Set(['navigation', 'banner', 'contentinfo', 'complementary', 'search', 'dialog', 'alertdialog']);

/**
 * class/id/data-testid tokens that mark boilerplate blocks (similar/related jobs,
 * cookie & consent banners, newsletter signups, "people also viewed", ads…).
 * Deliberately high-precision and word-bounded: it must never match a JD's own
 * section wrappers or headings (e.g. `description`, `responsibilities`,
 * `show-more-less-html__markup`), only the surrounding chrome.
 */
const BOILERPLATE_RE =
  /\b(similar|related|recommend|newsletter|subscrib|cookie|consent|gdpr|breadcrumb|paginat|advert|sponsor|promo|masthead)|\b(more|other)[-_]?jobs\b|\b(people|you)[-_]?(also|may)\b|\balso[-_]?(viewed|lik)/i;

/** Below this size a link-dominated block is treated as a widget (share bar, tag
 *  strip, related-jobs rail) rather than prose; above it, a class match is needed. */
const LINK_CLUSTER_MAX_LEN = 400;

function isChrome(el: Element): boolean {
  if (CHROME_TAGS.has(el.tagName)) return true;
  if (CHROME_ROLES.has(el.getAttribute('role') ?? '')) return true;
  const tokens = `${el.id} ${el.getAttribute('class') ?? ''} ${el.getAttribute('data-testid') ?? ''}`;
  if (BOILERPLATE_RE.test(tokens)) return true;
  // Compact, mostly-link blocks that dodged the class list (share/social bars,
  // related-job link strips). Prose has ~0 link density, so this leaves JD text
  // — including paragraphs with the odd inline link — untouched.
  const len = (el.textContent ?? '').trim().length;
  return len > 0 && len < LINK_CLUSTER_MAX_LEN && el.querySelectorAll('a').length >= 2 && linkDensity(el) >= 0.9;
}

/**
 * Remove page chrome from a subtree in place. Only descendants are considered,
 * so the root element itself (an adapter's chosen JD container) is never dropped
 * even if its own class looks chrome-ish. Operate on a *clone* to avoid mutating
 * the live page.
 */
export function stripChrome(root: Element): void {
  for (const el of Array.from(root.querySelectorAll('*'))) {
    if (!root.contains(el)) continue; // an ancestor was already removed
    if (isChrome(el)) el.remove();
  }
}

/** Fraction of an element's text that sits inside links — high in nav/related
 *  blocks, ~0 in prose. Used to keep `densestText` from choosing chrome. */
export function linkDensity(el: Element): number {
  const total = (el.textContent ?? '').trim().length;
  if (total === 0) return 1;
  let linked = 0;
  for (const a of Array.from(el.querySelectorAll('a'))) linked += (a.textContent ?? '').trim().length;
  return Math.min(1, linked / total);
}

/** Block-aware `text()`: first matching element's text with line breaks
 *  preserved and surrounding chrome (apply buttons, share bars, nested "similar
 *  jobs" widgets) stripped. */
export function richText(root: ParentNode, selectors: string[]): string {
  for (const sel of selectors) {
    const el = root.querySelector(sel);
    if (!el) continue;
    const clone = el.cloneNode(true) as Element;
    stripChrome(clone);
    const t = normalizeBlockText(blockText(clone));
    if (t) return t;
  }
  return '';
}

/** Read a meta/OG value by a list of property/name candidates. */
export function meta(doc: Document, names: string[]): string {
  for (const name of names) {
    const el = doc.querySelector(`meta[property="${name}"]`) ?? doc.querySelector(`meta[name="${name}"]`);
    const c = el?.getAttribute('content');
    if (c) return c.trim();
  }
  return '';
}

/** First non-empty text of the first matching selector. */
export function text(root: ParentNode, selectors: string[]): string {
  for (const sel of selectors) {
    const el = root.querySelector(sel);
    const t = el?.textContent?.trim();
    if (t) return t;
  }
  return '';
}

/** All JSON-LD JobPosting nodes on the page (flattening @graph + arrays). */
export function jsonLdJobPostings(doc: Document): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  for (const s of Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))) {
    let data: unknown;
    try {
      data = JSON.parse(s.textContent ?? '');
    } catch {
      continue;
    }
    const nodes: unknown[] = Array.isArray(data) ? data : [data, ...graph(data)];
    for (const n of nodes) {
      if (n && typeof n === 'object') {
        const o = n as Record<string, unknown>;
        if (o['@type'] === 'JobPosting' || (Array.isArray(o['@type']) && (o['@type'] as unknown[]).includes('JobPosting'))) out.push(o);
      }
    }
  }
  return out;
}

function graph(data: unknown): unknown[] {
  if (data && typeof data === 'object' && Array.isArray((data as Record<string, unknown>)['@graph'])) {
    return (data as Record<string, unknown>)['@graph'] as unknown[];
  }
  return [];
}

/** Map a JSON-LD JobPosting node onto our fields (best-effort). */
export function fromJsonLd(node: Record<string, unknown>, doc: Document) {
  const org = node['hiringOrganization'];
  const loc = node['jobLocation'];
  const company = typeof org === 'object' && org ? String((org as Record<string, unknown>)['name'] ?? '') : '';
  const location = jsonLdLocation(loc);
  const salary = jsonLdSalary(node['baseSalary']);
  const desc = typeof node['description'] === 'string' ? htmlToText(node['description'], doc) : '';
  return {
    title: typeof node['title'] === 'string' ? node['title'].trim() : '',
    company,
    location,
    description: desc,
    salary,
    employmentType: normalizeEmploymentType(node['employmentType']),
    postedAt: typeof node['datePosted'] === 'string' ? node['datePosted'] : null,
  };
}

function jsonLdLocation(loc: unknown): string {
  const first = Array.isArray(loc) ? loc[0] : loc;
  if (!first || typeof first !== 'object') return typeof loc === 'string' ? loc : '';
  const addr = (first as Record<string, unknown>)['address'];
  if (typeof addr === 'string') return addr;
  if (addr && typeof addr === 'object') {
    const a = addr as Record<string, unknown>;
    return [a['addressLocality'], a['addressRegion'], a['addressCountry']].filter((x) => typeof x === 'string' && x).join(', ');
  }
  return '';
}

function jsonLdSalary(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object') return null;
  const v = (raw as Record<string, unknown>)['value'];
  const currency = String((raw as Record<string, unknown>)['currency'] ?? '');
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    const min = o['minValue'];
    const max = o['maxValue'];
    const unit = o['unitText'];
    const range = [min, max].filter((x) => x != null).join('–');
    if (range) return `${currency} ${range}${unit ? ` / ${String(unit).toLowerCase()}` : ''}`.trim();
    if (o['value'] != null) return `${currency} ${String(o['value'])}`.trim();
  }
  return null;
}

export function normalizeEmploymentType(raw: unknown): string | null {
  const v = Array.isArray(raw) ? raw.join(', ') : raw;
  if (typeof v !== 'string' || !v) return null;
  return v
    .split(',')
    .map((s) =>
      s
        .trim()
        .toLowerCase()
        .replace(/_/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase()),
    )
    .join(', ');
}

/**
 * Extract a JSON object literal assigned to a variable inside any inline
 * <script> (e.g. `window._initialData = {...};`, `window.__remixContext = {...}`).
 * Reads script TEXT (works in the isolated world). Returns the parsed object
 * for the first script whose text contains `marker`, or null.
 */
export function embeddedAssignment(doc: Document, marker: string): unknown {
  for (const s of Array.from(doc.querySelectorAll('script'))) {
    const src = s.textContent ?? '';
    const idx = src.indexOf(marker);
    if (idx === -1) continue;
    const brace = src.indexOf('{', idx);
    if (brace === -1) continue;
    const json = balancedObject(src, brace);
    if (!json) continue;
    try {
      return JSON.parse(json);
    } catch {
      /* try next script */
    }
  }
  return null;
}

/** Parse JSON held as the textContent of an element (e.g. #__NEXT_DATA__). */
export function elementJson(doc: Document, selector: string): unknown {
  const el = doc.querySelector(selector);
  if (!el?.textContent) return null;
  try {
    return JSON.parse(el.textContent);
  } catch {
    return null;
  }
}

/** Slice a balanced {...} starting at `start`, honouring strings/escapes. */
export function balancedObject(src: string, start: number): string | null {
  let depth = 0;
  let inStr = false;
  let escaped = false;
  for (let i = start; i < src.length; i++) {
    const ch = src[i];
    if (inStr) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  return null;
}

/** Recursively find the longest HTML-ish string in a parsed object (description). */
export function longestHtmlString(obj: unknown, minLen = 200): string {
  let best = '';
  const visit = (v: unknown) => {
    if (typeof v === 'string') {
      if (v.length > best.length && (/<\/?[a-z][\s\S]*>/i.test(v) || v.length > minLen)) best = v;
    } else if (Array.isArray(v)) {
      v.forEach(visit);
    } else if (v && typeof v === 'object') {
      Object.values(v as Record<string, unknown>).forEach(visit);
    }
  };
  visit(obj);
  return best;
}

/** Shortest block worth treating as a description (avoids picking a stray crumb). */
const MIN_DESCRIPTION_LEN = 80;

/**
 * Pick the best description block on the page as a fallback when structured
 * signals are absent. Works on a chrome-stripped clone (nav/footer/asides/forms
 * and "similar jobs"/cookie boilerplate removed), then scores each candidate by
 * prose content — text length discounted by link density — so a link-heavy
 * wrapper never beats the actual JD it surrounds. Previously this took the
 * *longest* block, which reliably grabbed the contaminated wrapper.
 */
export function densestText(doc: Document): string {
  if (!doc.body) return '';
  const root = doc.body.cloneNode(true) as HTMLElement;
  stripChrome(root);
  const candidates = Array.from(
    root.querySelectorAll('article, main, [role="main"], [class*="description" i], [id*="description" i], section, div'),
  );
  let best = '';
  let bestScore = 0;
  for (const el of candidates) {
    const len = (el.textContent ?? '').trim().length;
    if (len < MIN_DESCRIPTION_LEN || len > 25_000) continue;
    const score = len * (1 - linkDensity(el));
    if (score > bestScore) {
      best = normalizeBlockText(blockText(el));
      bestScore = score;
    }
  }
  // Even the last-ditch fallback is the *stripped* body, so chrome stays out.
  return best || normalizeBlockText(blockText(root)).slice(0, 10_000);
}

/** Normalise an epoch (ms or s) or ISO string to ISO; null if unparseable. */
export function toIso(value: unknown): string | null {
  if (typeof value === 'number') {
    const ms = value > 1e12 ? value : value * 1000;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (typeof value === 'string' && value) {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? value : d.toISOString();
  }
  return null;
}

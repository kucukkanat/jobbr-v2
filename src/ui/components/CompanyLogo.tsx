import { useState } from 'preact/hooks';

/**
 * A company's mark for job cards — the domain favicon when we can derive one
 * from the posting URL, degrading to a deterministic colored monogram when the
 * URL is missing or the icon fails to load. We fetch favicons from DuckDuckGo's
 * icon service (rather than Google's) to keep the pipeline privacy-leaning, and
 * we never persist a logo field: the mark is always derived from data we already
 * store (`company` + `sourceUrl`), so it stays correct if either changes.
 */

/** Bare host (sans leading `www.`) for favicon lookup; '' when not a URL. */
function domainFromUrl(sourceUrl: string): string {
  const trimmed = sourceUrl.trim();
  if (!trimmed) return '';
  try {
    return new URL(trimmed).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** Stable hue per company so a given brand keeps one color across renders. */
function hueFor(seed: string): number {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) % 360;
  return h;
}

export function CompanyLogo({ company, sourceUrl = '', size = 28 }: { company: string; sourceUrl?: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  const domain = domainFromUrl(sourceUrl);
  const base = { width: size, height: size, flex: 'none', borderRadius: Math.round(size * 0.3) } as const;

  if (!domain || failed) {
    const letter = company.trim().charAt(0).toUpperCase() || '?';
    return (
      <span
        aria-hidden="true"
        style={{
          ...base,
          display: 'grid',
          placeItems: 'center',
          background: `hsl(${hueFor(company)} 45% 45%)`,
          color: '#fff',
          fontSize: Math.round(size * 0.45),
          fontWeight: 600,
        }}
        data-testid="company-logo-monogram"
      >
        {letter}
      </span>
    );
  }

  return (
    <img
      // Decorative: the company name is always shown as adjacent text.
      alt=""
      src={`https://icons.duckduckgo.com/ip3/${domain}.ico`}
      width={size}
      height={size}
      loading="lazy"
      onError={() => setFailed(true)}
      style={{ ...base, objectFit: 'contain', background: 'var(--surface-2)' }}
      data-testid="company-logo-img"
    />
  );
}

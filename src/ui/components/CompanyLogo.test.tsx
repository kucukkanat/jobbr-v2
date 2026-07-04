import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render } from 'preact';
import { CompanyLogo } from './CompanyLogo';

let host: HTMLDivElement;

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
});

afterEach(() => {
  render(null, host);
  host.remove();
});

const tick = () => new Promise((r) => setTimeout(r, 0));

const img = () => host.querySelector<HTMLImageElement>('[data-testid="company-logo-img"]');
const monogram = () => host.querySelector<HTMLElement>('[data-testid="company-logo-monogram"]');

describe('CompanyLogo', () => {
  it('renders a DuckDuckGo favicon from the posting domain, dropping www', () => {
    render(<CompanyLogo company="Acme" sourceUrl="https://www.acme.com/jobs/42#apply" />, host);
    expect(img()?.getAttribute('src')).toBe('https://icons.duckduckgo.com/ip3/acme.com.ico');
    expect(monogram()).toBeNull();
  });

  it('falls back to a monogram of the company initial when there is no URL', () => {
    render(<CompanyLogo company="stripe" sourceUrl="" />, host);
    expect(img()).toBeNull();
    expect(monogram()?.textContent).toBe('S');
  });

  it('falls back to a monogram when the URL is not parseable', () => {
    render(<CompanyLogo company="Globex" sourceUrl="not a url" />, host);
    expect(img()).toBeNull();
    expect(monogram()?.textContent).toBe('G');
  });

  it('swaps the failed favicon for a monogram on image error', async () => {
    render(<CompanyLogo company="Initech" sourceUrl="https://initech.com/careers" />, host);
    const el = img();
    expect(el).not.toBeNull();
    el?.dispatchEvent(new Event('error'));
    await tick(); // preact defers the re-render from setState
    expect(img()).toBeNull();
    expect(monogram()?.textContent).toBe('I');
  });

  it('shows a placeholder glyph when there is no company name to seed a letter', () => {
    render(<CompanyLogo company="" sourceUrl="" />, host);
    expect(monogram()?.textContent).toBe('?');
  });
});

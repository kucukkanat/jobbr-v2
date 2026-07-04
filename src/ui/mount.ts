import { render, type ComponentChild } from 'preact';

/* Pre-render theme sync: MV3 CSP forbids inline scripts, so this module-scope
   read (imported before any render call) is the earliest CSP-safe moment to
   set data-theme — it beats first paint and kills the wrong-theme flash.
   useTheme() mirrors the resolved theme into localStorage for this read. */
const saved = localStorage.getItem('copilot.theme');
document.documentElement.setAttribute(
  'data-theme',
  saved === 'light' || saved === 'dark' ? saved : window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark',
);

/** Mount a Preact tree into #root, failing loudly if the host HTML is wrong. */
export function mount(node: ComponentChild): void {
  const root = document.getElementById('root');
  if (!root) throw new Error('Mount failed: #root element is missing from the page.');
  render(node, root);
}

import { startContentScript } from '@/lib/content/main';

// Declared content scripts on the curated allowlist (PRD §5 tier 1).
// Passive behaviour only: autofill availability + submit auto-detect.
export default defineContentScript({
  matches: [
    '*://*.linkedin.com/*',
    '*://*.indeed.com/*',
    '*://*.glassdoor.com/*',
    '*://boards.greenhouse.io/*',
    '*://*.lever.co/*',
    '*://*.ashbyhq.com/*',
    '*://*.myworkdayjobs.com/*',
    '*://*.workable.com/*',
  ],
  runAt: 'document_idle',
  main() {
    startContentScript();
  },
});

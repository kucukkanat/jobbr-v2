# Job-Seeker Copilot

A **privacy-first Chrome (MV3) extension** that helps job seekers track applications, tailor résumés and cover letters per posting, prep for interviews, and autofill application forms — with a human always in the loop.

> **The spine:** there is no backend. All application data and all AI credentials live on your machine and are never transmitted to any server we operate. The only outbound traffic is your own **BYOK** (bring-your-own-key) calls to your chosen AI provider. _Your job search, your keys, your data, on your machine._

Built to the [Software Design Document](./PRD.md).

---

## Highlights

- **Add job (one click)** — parse the posting on the current page and save it to the tracker. Two modes, toggleable in settings or on the fly: **Fast** (programmatic, on-device, no AI cost) using per-site parsers for **LinkedIn, Indeed, Glassdoor, Greenhouse, Lever** (JSON-LD → embedded state → DOM → OG fallback), or **AI** (cleans up the fields with your model).
- **Check compatibility** — scores your profile against a job (0–100) using a combined, research-backed HR rubric (KSAO, person–job/person–org fit, competency assessment, O*NET/ESCO skill matching) with a weighted dimensional breakdown, matched strengths, must-have/nice-to-have gaps, and recommendations. If you have no profile yet, it points you to create one first.
- **Profile from a file** — upload a **PDF, DOCX, or DOC**; text is extracted on-device (pdf.js / mammoth), then your AI structures it into a profile you review and save.
- **Application tracker** — board + list views, six-stage pipeline, auto-detect submissions on known sites with a one-tap _“Log this?”_, follow-up reminders via `chrome.alarms` + notifications.
- **Résumé tailoring** — diff-to-approve: the model proposes per-bullet changes against your master; you accept/reject each. Accepted diffs _are_ the stored overlay. A built-in fabrication guardrail (only rephrases what's already true). ATS-safe export: plain text, Markdown, and print-to-PDF.
- **Cover letters** — streamed first drafts from your profile + the JD + a saved voice sample, then freely editable.
- **Interview prep** — tailored brief (questions, talking points, sharp questions to ask, honest gap list) and an **interactive mock interviewer** with per-answer STAR/specificity/relevance scoring and one-tap _save to Story Bank_.
- **Smart autofill** — heuristics first (`autocomplete`, `<label for>`, name/placeholder/ARIA), AI fallback for ambiguous fields, React-safe filling via the native value setter. **The extension never clicks submit — you do.**
- **BYOK AI** — one OpenAI-compatible client; first-class presets for **OpenRouter** and **DeepSeek**; any compatible endpoint via custom base URL. Per-task model routing, user-editable prompts, live cost/spend accounting.
- **Encrypted backup** — at-rest is local plaintext (OS-trust, by design); **export bundles are AES-256-GCM encrypted** with a PBKDF2-derived key (your key is never exported).

## Architecture

Four runtime surfaces with a strict trust boundary (see [PRD §3](./PRD.md)):

| Surface | Role |
|---|---|
| **Background worker** | The _only_ place the BYOK key lives in memory. AI gateway, model routing, cost accounting, alarms. |
| **Content scripts** | Allowlist (declared) + `activeTab` (on demand). Extract minimal page context, fill forms. **Never see the key.** |
| **Side panel** | Preact app: tracker board, tailoring diff, brief, mock interview, story bank, profile. |
| **Popup + Options** | Quick-action launcher; settings (provider/key, routing, prompt editor, spend, backup). |

```
content script → port → worker (attaches key, calls provider) → streams tokens back → UI
```

### Tech

WXT · Preact · Dexie (IndexedDB) · TypeScript (strict) · Bun · Vitest. Web Crypto for the encrypted backup. No runtime dependency beyond `preact` and `dexie`.

### Source layout

```
src/
  entrypoints/        WXT entrypoints (background, content, popup, sidepanel, options)
  lib/
    ai/               OpenAI-compatible client, SSE streaming, prompts, routing, cost, service
    autofill/         field taxonomy, heuristics, React-safe DOM fill, engine
    background/       worker main + reminders
    content/          content-script controller + JD capture
    domain/           types + factories (the data model)
    messaging/        port protocol + typed client (trust boundary)
    resume/           master derivation + ATS-safe rendering
    storage/          Dexie schema, repos, vault (key), config store, crypto, backup
  ui/                 design system + Preact components and views
test/
  e2e/                live OpenRouter tests
```

## Getting started

### Prerequisites

- [**Bun**](https://bun.sh) ≥ 1.1 (runtime, package manager, and test runner)
- **Google Chrome** (or any Chromium browser — Edge, Brave, Arc) with MV3 support
- A **BYOK API key** for an OpenAI-compatible provider — e.g. [OpenRouter](https://openrouter.ai/keys) or [DeepSeek](https://platform.deepseek.com). Nothing runs against our servers; there are none.

### 1. Install dependencies

```bash
bun install
```

### 2. Build the extension

```bash
bun run build          # production build → .output/chrome-mv3
```

Other build targets:

```bash
bun run zip            # packaged .zip for the Chrome Web Store
bun run build:firefox  # Firefox MV3 variant → .output/firefox-mv3
```

### 3. Add it to Chrome (load unpacked)

The build is unpacked, so you side-load it directly — no Web Store account needed:

1. Open **`chrome://extensions`** in Chrome.
2. Toggle **Developer mode** on (top-right).
3. Click **Load unpacked** and select the build output folder: **`.output/chrome-mv3`**.
4. The **Job-Seeker Copilot** card appears. Click the puzzle-piece icon in the toolbar and **pin** it for one-click access.

> Reloading after a rebuild: run `bun run build` again, then click the **↻ reload** icon on the extension card. During active development, use the HMR flow below instead.

### Develop with hot reload

```bash
bun run dev            # launches a Chrome instance with the extension + HMR (WXT)
```

WXT opens a dedicated Chrome profile with the extension already loaded and live-reloads on source changes — no manual `chrome://extensions` step.

## How to use

### First run — two-minute setup

1. **Add your key.** Open the extension → **Settings → Provider & key**. Pick **OpenRouter**, **DeepSeek**, or a **custom** OpenAI-compatible base URL, paste your key, and click **Validate & save**. The key is held only in the background worker and stored in `chrome.storage.local` — never in a content script, a backup, or a log.
2. **Create your profile.** Go to **Profile → Import from résumé** and upload a **PDF / DOCX / DOC** (text is extracted on-device), or paste a résumé. Your AI structures it into a profile you review and save. Your résumé is the single source of truth — EEO answers ride along with it.

### Day-to-day flow

1. **Add a job.** On any posting (LinkedIn, Indeed, Glassdoor, Greenhouse, Lever…), click the toolbar icon → **Add job**. *Fast* mode parses it on-device for free; *AI* mode cleans up the fields with your model. It lands in the tracker.
2. **Check compatibility.** Score your profile against the posting (0–100) with a dimensional breakdown, matched strengths, and must-have/nice-to-have gaps.
3. **Tailor your résumé.** The model proposes per-bullet changes against your master; **accept or reject each diff**. Accepted diffs *are* the stored overlay — it only rephrases what's already true. Export ATS-safe as text, Markdown, or print-to-PDF.
4. **Draft a cover letter.** Streamed from your profile + the JD + a saved voice sample, then freely editable.
5. **Prep for the interview.** Generate a tailored brief and run the interactive **mock interviewer** with per-answer STAR/specificity scoring; save strong answers to your Story Bank.
6. **Autofill the application.** On the application form, click **Autofill** — heuristics first, AI fallback for ambiguous fields. **The extension fills; you review and click submit. It never auto-submits.**
7. **Track & follow up.** Board + list views across a six-stage pipeline; submissions on known sites surface a one-tap *"Log this?"*, and follow-up reminders fire via `chrome.alarms`.
8. **Back up (optional).** Export an **AES-256-GCM encrypted** bundle (PBKDF2-derived key). Your API key is never included in the export.

## Testing

Unit/integration and E2E are **separate commands** (per project convention):

```bash
bun test               # unit + integration (no network) — 83 tests
bun run test:coverage  # with V8 coverage
bun run test:e2e       # LIVE OpenRouter calls — needs OPENROUTER_API_KEY in .env
```

`.env`:

```
OPENROUTER_API_KEY=sk-or-...
```

The e2e suite (`test/e2e`) exercises the real AI subsystem: streaming, mid-stream abort, résumé tailoring, brief generation, answer scoring, JD parsing, and cover-letter streaming — all against `openai/gpt-4o-mini` to stay fast and cheap.

## Using the library modules

The `src/lib` modules are framework-agnostic and usable on their own.

**Stream a completion (worker or Node):**

```ts
import { streamChat } from '@/lib/ai/client';

const config = { provider: 'openrouter', baseUrl: 'https://openrouter.ai/api/v1', modelOverrides: {} };
for await (const ev of streamChat(config, apiKey, {
  model: 'openai/gpt-4o-mini',
  messages: [{ role: 'user', content: 'Hello!' }],
})) {
  if (ev.type === 'delta') process.stdout.write(ev.text);
}
```

**Tailor a résumé (structured, parsed & guardrailed):**

```ts
import { tailorResume } from '@/lib/ai/service';
import { DEFAULT_TEMPLATES } from '@/lib/ai/prompts';

const ctx = { config, apiKey, templates: DEFAULT_TEMPLATES };
const { diffs } = await tailorResume(ctx, { jobDescription, resume: master, profile });
// diffs[i].status === 'proposed' → present to the user to accept/reject
```

**Autofill a form (heuristics + optional AI fallback):**

```ts
import { runAutofill } from '@/lib/autofill/engine';

const report = await runAutofill(profile, {
  aiMapper: async (skeleton, vocabulary) => callWorker({ type: 'mapFields', scope: { formSkeleton: skeleton, vocabulary } }),
});
console.log(`Filled ${report.filled}/${report.total} fields`);
```

**Encrypt a backup:**

```ts
import { encryptBundle, decryptBundle } from '@/lib/storage/crypto';

const bundle = await encryptBundle(data, passphrase); // AES-GCM + PBKDF2
const restored = await decryptBundle(bundle, passphrase);
```

## Privacy & security

- **Local-only, never transmitted** by us. The honest claim is _not_ “encrypted at rest” — at-rest is deliberate OS-trust plaintext ([PRD §9](./PRD.md)).
- The BYOK key lives only in the worker, is stored separately in `chrome.storage.local`, is masked in the UI (last-4), is never logged, and is never placed in an error payload or a backup.
- Permissions follow a three-tier model with **no `<all_urls>`**: a curated allowlist, `activeTab` for the long tail, and optional per-site grants.

## License

MIT

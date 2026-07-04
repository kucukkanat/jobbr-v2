# Job-Seeker Copilot — Software Design Document

*Working title; product name TBD. Draft v0.1, produced from the design interview. Sections marked ⟨proposed⟩ are defaults for your review; everything else was decided during the interview.*

---

## 1. Overview

A privacy-first Chrome (MV3) extension that helps job seekers **track applications**, **tailor résumés and cover letters per posting**, **prepare for interviews**, and **autofill application forms** — with a human always in the loop.

The defining constraint: **there is no backend.** All application data and all AI credentials live on the user's machine and are never transmitted to any server we operate. The only outbound traffic is the user's own BYOK calls to their chosen AI provider. This is the product's spine and primary differentiator — *your job search, your keys, your data, on your machine.*

AI is **bring-your-own-key (BYOK)** against any OpenAI-compatible endpoint, with first-class presets for **OpenRouter** and **DeepSeek**.

### Target user
Job seekers running a high-volume, organized search who care about privacy and cost control. Power users get deep configurability (editable prompts, per-task models); normal users get sensible defaults.

---

## 2. Goals & non-goals

**Goals (v1)**
- Track applications through a pipeline, auto-detecting submissions on known sites.
- Tailor résumés (diff-to-approve) and generate cover letters per posting.
- Generate interview prep briefs and run interactive mock interviews.
- Autofill application forms across major job sites + a generic fallback — the human always clicks submit.
- BYOK AI with per-task model routing and user-editable prompts.

**Non-goals (v1)**
- No server, no account, no cloud sync (single-device; portability via encrypted export/import).
- **No auto-submission of any application — ever.** The human submits.
- No `<all_urls>` permission.
- No bulk / mass auto-apply.
- No preservation of the user's own résumé file design (ATS-safe re-render instead; design-preserving is ⟨v2⟩).

---

## 3. Architecture

MV3 extension with four runtime surfaces and a strict trust boundary.

**Components**
- **Background service worker** — the *only* place the BYOK key is ever held in memory. Owns all provider calls, model routing, prompt assembly, cost accounting, and alarms. Stateless compute; all persistent state lives in IndexedDB.
- **Content scripts** — injected two ways: (a) *declared* on the curated job-site allowlist for passive behavior (autofill availability, submit auto-detect); (b) *on demand* via `activeTab` when the user invokes the extension on a non-listed page. Content scripts never see the key — they message the worker.
- **UI (popup + side panel)** — Preact app. The side panel hosts heavier surfaces (tracker board, tailoring diff view, mock interview); the popup is a quick-action launcher.
- **Options page** — settings: provider/key config, per-task model overrides, prompt template editor, export/import.
- **Offscreen document** ⟨proposed⟩ — for DOM-dependent work MV3 workers can't do: parsing uploaded résumés and rendering DOCX/PDF.

**Trust boundary (critical)**
Content scripts run on arbitrary pages — including, via `activeTab`, untrusted ones. They must never hold credentials. Flow for any AI-assisted action originating on a page:

> content script extracts minimal context (stripped form skeleton or JD text) → port to worker → worker assembles prompt, attaches key, calls provider → streams result back over a long-lived port → content script / UI applies it.

**Streaming + worker lifecycle**
MV3 may terminate the worker when idle. Long AI streams are kept alive by an open `chrome.runtime` port for the duration of the fetch stream; tokens relay to the UI as they arrive. No state is parked in the worker between messages.

---

## 4. Tech stack

| Layer | Choice | Notes |
|---|---|---|
| Framework | **WXT** | File-based MV3 entrypoints, Vite-based, TS-first, HMR across worker/content/popup, cross-browser manifest generation. |
| UI | **Preact** (React-compat) | ~3KB; React ecosystem via `preact/compat`. Drop to full React only if a dependency demands it. |
| Storage | **Dexie** | Ergonomic IndexedDB: typed tables, indexes, migrations. |
| Toolchain | **Bun** | Package mgmt, scripts, tests. Vite dev server runs under Bun; Node is the safe fallback. |
| Language | **TypeScript** (strict) | |
| AI client | OpenAI-compatible `fetch` wrapper | SSE streaming; provider presets. |
| Résumé parse | `pdf.js` (PDF), `mammoth` (DOCX) → text → AI extract | Runs in offscreen doc. |
| Résumé render | `docx` lib (DOCX) + `@react-pdf/renderer` (PDF) ⟨proposed⟩ | Single-column, text-selectable, ATS-safe output. |
| Voice (⟨v1 opt-in⟩) | Web Speech API | `SpeechSynthesis` local; `SpeechRecognition` server-backed → opt-in + disclosed. |

---

## 5. Permissions model

Three tiers; **no `<all_urls>`.**

1. **Declared content scripts on a curated allowlist** — `linkedin.com`, `indeed.com`, `glassdoor.com`, `boards.greenhouse.io`, `*.lever.co`, `*.ashbyhq.com`, `*.myworkdayjobs.com`, `*.workable.com` (extensible). Enables passive autofill availability + submit auto-detect on the sites that matter most.
2. **`activeTab`** — for the long tail. On any unlisted careers page, the user clicks the toolbar icon to grant temporary access and inject the autofill engine. **The invocation gesture *is* the human-in-the-loop checkpoint.**
3. **`optional_host_permissions`** — a one-click "always run on this site," requested at runtime for a non-listed site the user uses often.

Plus: `storage`, `alarms`, `notifications`, `offscreen`, `sidePanel`, and host permissions for fixed API endpoints (`api.openrouter.ai`, `api.deepseek.com`) + any user-added base URL (requested as optional the moment they add it).

Keeps the privacy claim honest, eases store review, and improves install conversion. **Tradeoff:** long-tail sites require a click to fill — acceptable, arguably desirable.

---

## 6. Data model

IndexedDB via Dexie. **Profile is the spine** — the structured superset that feeds autofill, résumé rendering, and prep.

| Entity | Purpose |
|---|---|
| **Profile** | Contact, links, work history, education, skills, EEO/demographic answers, saved custom Q&A. |
| **Story** (Story Bank) | STAR accomplishments (situation/task/action/result), tags, linked roles. Feeds résumé bullets, brief, mock. |
| **ResumeMaster** | Curated baseline view over Profile (chosen bullets, ordering, summary). |
| **ResumeOverlay** | Per-application *delta* on the master: swapped bullets, retuned summary, emphasized keywords. Never a full copy. **= the accepted tailoring diff.** |
| **CoverLetter** | Per-application draft; references VoiceProfile. |
| **VoiceProfile** | Saved tone/style sample(s) for cover-letter voice. |
| **Application** | Tracker card: company, role, JDSnapshot ref, source URL, stage, date, ResumeOverlay ref, CoverLetter ref, contacts, notes, next-action/reminder, salary, location. |
| **JDSnapshot** | Captured JD text + metadata at apply time (so later edits on the site don't rewrite history). |
| **InterviewBrief** | Generated prep doc for an Application. |
| **MockSession** | Interviewer config, Q/A transcript, per-answer feedback, scorecard. |
| **PromptTemplate** | Task id, editable instruction body, system scaffold (non-editable), variable bindings, `isModified` flag. |
| **ProviderConfig** | Provider preset, base URL, model-per-task overrides. (Key stored separately in `chrome.storage.local`, not Dexie — see §9.) |
| **Settings** | UI prefs, feature flags. |

```ts
// Dexie schema sketch
db.version(1).stores({
  profile:          '++id',
  stories:          '++id, *tags',
  resumeMasters:    '++id',
  resumeOverlays:   '++id, applicationId',
  coverLetters:     '++id, applicationId',
  voiceProfiles:    '++id',
  applications:     '++id, stage, company, updatedAt',
  jdSnapshots:      '++id, applicationId',
  interviewBriefs:  '++id, applicationId',
  mockSessions:     '++id, applicationId',
  promptTemplates:  '&taskId',
  settings:         '&key',
});
```

**Export / import** — at-rest storage is plaintext (OS-trust, §9), but **export bundles are passphrase-encrypted** (AES-GCM, key via PBKDF2) because a backup file travels off the machine to cloud/USB. This is the single-device durability valve: new laptop → restore from the encrypted bundle.

---

## 7. AI subsystem (BYOK)

**Provider abstraction** — one OpenAI-compatible client; presets configure base URL + headers for OpenRouter and DeepSeek; any other compatible endpoint via a custom base URL.

**Model routing** — each task (field-mapping, résumé tailoring, cover letter, brief, mock, JD parsing) has a default model; an advanced panel lets the user override per task. Cheap models for grunt work (mapping/parsing), stronger models for writing — the user's call.

**Prompt engine** — templating with a defined **variable namespace** (`{{profile.*}}`, `{{jobDescription}}`, `{{resume}}`, `{{company}}`, `{{story.*}}`, …). Each template = a **system-owned output scaffold** (output contract / JSON schema — not editable) + a **user-editable instruction body** (tone, emphasis, style). Per-template **reset-to-default**. Full creative control without letting a user break structured tasks (e.g. the field-map JSON the autofill engine parses).

**Cost / token UX** ⟨proposed⟩ — pre-action estimate ("~$0.003 for this cover letter"), running spend counter, per-model cost hints. Usage parsed from provider responses.

**Reliability** — retries with backoff, timeout handling, graceful degradation on model error/rate-limit, clear surfacing of provider errors (e.g. out of credit).

**Key boundary** — key in worker memory only, loaded from `chrome.storage.local`; never logged, never in error payloads, never reachable from a content script.

---

## 8. Feature pillars

### 8.1 Application tracking
- **Board + list toggle.** Stages: Saved → Applied → Screening → Interview → Offer → Closed. Table view for power users.
- **Auto-detect with confirm.** The allowlist content scripts already mediate the submit click for autofill, so the same layer detects submission, snapshots JD/title/company/URL, and surfaces a one-tap *"Log this?"* — proposing, never silently logging (kills false positives, keeps it HITL). The new card lands pre-filled and linked to the exact ResumeOverlay + CoverLetter used.
- **Reminders.** `chrome.alarms` + `notifications` for follow-up nudges ("no reply in 7 days") and interview dates.

### 8.2 Autofill & automation
- **Ceiling: autofill, human submits.** The extension never clicks submit. Non-negotiable, and the store/ToS-defensible posture.
- **Adapter architecture.** Per-site adapters for big targets (LinkedIn, Indeed, Greenhouse, Lever, Ashby, Workday) + a generic heuristic/AI fallback for everything else.
- **Field-mapping pipeline.** Heuristics first — `autocomplete` attributes, `<label for>` association, `name`/`id`/placeholder patterns, ARIA roles. AI fallback only when ambiguous: the content script sends a *stripped* form skeleton (structure + labels, no user data) to the worker; the model returns a field→Profile map; the script fills.
- **React-safe filling.** Modern forms (LinkedIn Easy Apply) use React-controlled inputs that ignore `el.value = x`. The adapter sets via the native setter and dispatches a synthetic event so React registers the change:
```js
const setter = Object.getOwnPropertyDescriptor(
  window.HTMLInputElement.prototype, 'value').set;
setter.call(input, value);
input.dispatchEvent(new Event('input', { bubbles: true }));
```
- **activeTab flow.** Unlisted page → user clicks the icon → temporary host access → engine injects → maps → fills → user reviews → user submits.

### 8.3 Résumé & cover-letter tailoring
- **Model: Profile → master → overlay.** One Profile (source of truth, shared with autofill); one curated ResumeMaster; per-application ResumeOverlay storing only the delta. Storage stays tiny, master edits propagate, every tailoring is auditable.
- **Tailoring = diff-to-approve.** The model proposes changes against the master as a per-change diff; the user accepts/rejects each. Accepted diffs *are* the overlay — output style and storage model are one mechanism. The per-change sign-off doubles as a **fabrication guardrail**: no silent inflation of experience (a hallucinated claim on a résumé gets you fired).
- **Cover letters.** Not a diff — a fresh draft from Profile + JD + saved VoiceProfile, then freely editable with per-paragraph regenerate.
- **Rendering: ATS-safe first.** Single-column, semantic **DOCX + PDF** rendered in-browser from the tailored content, plus **copy-as-plain-text** for web forms. Parsers silently reject multi-column/graphical résumés, so we don't ship those. Preserving the user's own uploaded `.docx` design is ⟨v2⟩ (run-mapping is fiddly and risks ATS-safety).

### 8.4 Interview prep
- **Static brief.** Tailored question set (behavioral + role + technical), experience→JD talking points, sharp questions to ask them, gap list — from JD + Profile + Story Bank + model knowledge (optionally enriched by the company page the user is viewing).
- **Interactive mock.** An AI interviewer tuned to role/seniority/company asks one question at a time, gives per-answer feedback (STAR adherence, specificity, relevance) and a session scorecard. Strong answers offer one-tap **save to Story Bank** — a compounding loop.
- **Modality.** Text-first; **opt-in voice** via Web Speech. Disclose that `SpeechRecognition` streams audio to Google; the synthesized interviewer voice is local.
- **Story Bank.** Shipped in v1 as the connective tissue across brief, mock, and résumé bullets.
- **Company-research limit.** No server means deep company research leans on the model's parametric knowledge (good for big names, thin for obscure ones) unless the user pastes context or is on the company page. Stated plainly in-product.

---

## 9. Security & privacy

- **Threat model.** Data is local-only with zero network surface beyond the user's own provider calls. The remaining surface is local disk access — a high-bar threat (implies an already-compromised machine).
- **At-rest: OS-trust (plaintext).** Deliberate: the BYOK key is low-value and instantly revocable, and browser-derived encryption wouldn't stop the local-malware threat that defeats plaintext. The unlock friction isn't worth the marginal gain for a mass-market tool.
- **Honest positioning.** The claim is *"local-only, never transmitted"* — **not** "encrypted at rest." Keep marketing/store copy precise.
- **Vault abstraction.** All storage reads/writes go through a thin vault layer so opt-in passphrase/PRF encryption can be added in ⟨v2⟩ without touching call sites.
- **Key hygiene.** Masked input, validate-on-save against the provider, display last-4 only, never logged or in error payloads.
- **MV3 hardening.** No remote code (store policy + CSP); content-script isolation; minimal permissions; `activeTab` over broad host grants.
- **Web Store data disclosure.** Declare: no data collected/transmitted by us; BYOK key stored locally; provider calls go to the user's chosen endpoint under that provider's policy.

---

## 10. Onboarding ⟨proposed⟩
1. **Key setup** — pick provider (OpenRouter / DeepSeek / custom), paste key, validate.
2. **Profile bootstrap** — upload an existing résumé (PDF/DOCX) → parsed (pdf.js / mammoth) → AI extracts structured fields → user reviews/edits → Profile populated. Skippable in favor of manual entry.
3. **Defaults applied** — per-task models, prompt templates, pipeline stages.

---

## 11. Phasing

**v1** — four pillars (tracking; autofill + human-submit; résumé/CL tailoring; prep with brief + mock + story bank); BYOK with routing + editable prompts; 3-tier permissions; ATS-safe render; encrypted export/import; OS-trust at rest.

**v2 ⟨proposed⟩** — opt-in passphrase/WebAuthn-PRF encryption; design-preserving `.docx` tailoring; voice-mock polish; more site adapters; named/multiple profiles; optional sync (P2P / self-host) if demand appears; Argon2-WASM for the export KDF.

---

## 12. Risks & open questions

- **LinkedIn ToS.** Autofill-not-submit, user-initiated, no bulk, no scraping-at-scale, human submit — the defensible posture. But LinkedIn may object to *any* automation; keep the footprint conservative and monitor. (Same caution for Workday-class enterprise ATS.)
- **Store review.** Broad-ish allowlist host permissions need clear per-domain justification; the no-`<all_urls>` choice helps materially.
- **ATS-render fidelity.** Validate output against common parsers; iterate templates.
- **AI cost variability.** Surface estimates and spend to avoid bill shock; default to cheap models for grunt tasks.
- **Adapter maintenance.** Job sites change DOM frequently; adapters need monitoring/versioning. The heuristic + AI fallback limits breakage blast radius.
- **Open:** field-level detail of the data model (§6); exact cost-UX surfacing; onboarding copy; which surface (side panel vs popup) hosts each view.
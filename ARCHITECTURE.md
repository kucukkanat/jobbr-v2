# Architecture — Job-Seeker Copilot

> **Purpose.** This is the navigational map of the codebase: what each module does, where things
> live, the data model, and the load-bearing invariants. Read this **instead of** re-scanning `src/`
> before implementing a feature or refactoring. Keep it current — see [`CLAUDE.md`](./CLAUDE.md) for
> when to update it. For product intent see [`PRD.md`](./PRD.md); for consumer usage see
> [`README.md`](./README.md). When code and this file disagree, the code is truth — fix this file.

**One line:** a privacy-first Chrome **MV3** extension (WXT + Preact + Dexie, strict TS, Bun) that
tracks job applications, tailors résumés/cover letters, preps interviews, and autofills forms — BYOK
AI, no backend, human always in the loop.

---

## 1. Runtime surfaces & the trust boundary (the spine)

Four MV3 surfaces. **The BYOK API key lives in exactly one place: the background worker's memory,
loaded per-request from the vault.** Everything else is designed around that.

| Surface | Entry | Role |
|---|---|---|
| **Background worker** | `entrypoints/background.ts` → `lib/background/main.ts` | The *only* holder of the key. AI gateway, model routing, cost metering, alarms/reminders, side-panel deep-link wiring. No cross-request state. |
| **Content scripts** | `entrypoints/content.ts` → `lib/content/main.ts` | Declared on a curated allowlist (passive: autofill availability + submit auto-detect) + `activeTab` on demand. **Never see the key.** Extract minimal page context, fill forms, render the floating pill. |
| **Side panel** | `entrypoints/sidepanel/` → `ui/sidepanel/SidePanel.tsx` | Preact app: tracker board, résumé manager, per-application workbench (tailor/cover/brief/mock/fit). |
| **Popup + Options** | `entrypoints/{popup,options}/` → `ui/{popup/Popup,options/Options}.tsx` | Popup = quick-action launcher (add job, autofill, nav). Options = full `SettingsView`. |

**The boundary flow (never violate):**
```
content script / UI  →  chrome.runtime port ('copilot')  →  worker (attaches key, calls provider)
                     ←  streamed tokens / result / typed error  ←
```
Clients send only non-secret semantic context (a `VarScope`, a stripped form skeleton). The worker
attaches key + provider config + templates, calls the provider, streams back. Key **never** enters
Dexie, a backup bundle, a log, or an error payload. See §5 (messaging) and §11 (invariants).

---

## 2. Where things live (`src/lib` = framework-agnostic core; `src/ui` = Preact)

```
src/
  entrypoints/        WXT MV3 entrypoints (background, content, popup, sidepanel, options + index.html hosts)
  lib/
    ai/               OpenAI-compatible client, SSE streaming, prompt engine, task routing, cost, decoders, errors
    autofill/         field taxonomy, heuristics, React-safe DOM fill, engine (heuristics + AI fallback)
    background/        worker main (message dispatch, metering) + reminders (alarms/notifications)
    content/           content-script controller, floating pill, JD capture, content↔bg protocol
    domain/            types.ts (THE data model) + factories.ts (blank/new-entity constructors)
    files/             upload text extraction (pdf.js / mammoth / legacy .doc best-effort)
    jobs/              tracker persistence + URL-dedupe
    messaging/         worker port protocol + typed client (the trust boundary contract)
    navigation/        SIDEPANEL_ROUTE_KEY constant (deep-link handoff)
    parse/             per-site JD adapters + isolated-world-safe DOM/JSON-LD extraction primitives
    resume/            master→content derivation, ATS-safe text/markdown render, pdf-lib PDF, diff application
    storage/           Dexie schema+migrations, repos, vault (key), config store, crypto, backup
  ui/
    components/         design system (primitives, layout, Icon, CompanyLogo, toast) + resume/ editor widgets
    hooks/              useLiveQuery (Dexie), useStore (chrome.storage), useTheme
    lib/                jobs (add-job flow), score, tabs (page plumbing), testIds, time
    options|popup|settings|sidepanel/   the four app shells + side-panel views/tabs
    mount.ts, theme.css
test/                  e2e/ (LIVE OpenRouter) + setup files;  unit/integration tests are colocated *.test.ts(x) in src/
```

Path alias: **`@/` → `src/`** (vitest + wxt). ESM only. `~340` LOC avg per lib file; ~13k non-test LOC.

---

## 3. Domain data model (`lib/domain/types.ts` — the spine, all serializable)

Aliases: `ID = number`, `ISODate = string`. **There is no `Profile` entity** — the résumé
(`ResumeDocument` / `ResumeMaster`) *is* the single source of truth (the PRD's "Profile" was folded
into résumés; the `profile` table was dropped in Dexie v6). EEO answers ride on each `ResumeDocument`.

**Structured core**
- `Contact` — fullName, email, phone, location, headline
- `Link` — label, url
- `WorkExperience` — id, company, title, location, startDate, endDate (`null`=present), bullets[]
- `Education` — id, school, degree, field, startDate, endDate, notes
- `EeoAnswers` — workAuthorization, requiresSponsorship (`'yes'|'no'|''`)
- **`ResumeDocument`** — contact, links[], summary, work[], education[], skills[], eeo *(shared by masters + overlays)*

**Résumé / tailoring**
- `ResumeMaster` extends `ResumeDocument` — +id, name, updatedAt
- `ResumeExperience` / `ResumeContent` — flattened *render* projection (from `deriveContent`)
- `ResumeDiff` — id, op (`add|remove|replace`), target (`summary|bullet`), experienceId?, before?, after?, rationale, status (`proposed|accepted|rejected`) — *one reviewable tailoring change*
- `ResumeOverlay` — id, applicationId, name, masterId, diffs[], emphasizedKeywords[], `editedDocument` (`null`=derive from base+accepted diffs; manual edits win), timestamps *(the delta, never a full copy)*

**Application graph**
- `Application` — id, company, role, sourceUrl, stage, jdSnapshotId?, resumeOverlayId?, coverLetterId?, contacts[], notes, salary, location, nextActionAt, nextActionNote, timestamps
- `STAGES` = `['saved','applied','screening','interview','offer','closed']`; `Stage` derived
- `JDSnapshot` — immutable capture: applicationId, company, title, location, text, sourceUrl, capturedAt
- `CoverLetter` — applicationId, voiceProfileId?, paragraphs[], updatedAt
- `VoiceProfile` — name, sample, createdAt
- `Story` (STAR) — title, situation, task, action, result, tags[], linkedRoles[], createdAt

**AI outputs**
- `CompatibilityReport` — applicationId, overallScore, `CompatibilityDimension[]` (name, weight, score, rationale), matchedStrengths[], `CompatibilityGap[]` (requirement, type `must-have|nice-to-have`, note), recommendations[], assumptions[], resumeId?, resumeName?, model, createdAt
- `InterviewBrief` — applicationId, `BriefQuestion[]` (category `behavioral|role|technical`, question, talkingPoints[]), talkingPoints[], questionsToAsk[], gaps[]
- `MockSession` — applicationId?, `MockConfig` (role, seniority, company, style `friendly|neutral|tough`, focus `behavioral|technical|mixed`), `MockTurn[]` (role, text, feedback?), `AnswerFeedback` scorecard (starAdherence, specificity, relevance, notes)
- `Settings` — generic `{key, value: unknown}` bag

`PromptTemplate` and `ProviderConfig` are **not** here — they live in `lib/ai/` (see §4).
`factories.ts` provides `nowIso`, `uid`, `emptyResumeDocument`, `documentIsEmpty`, `blankWork/blankEdu`,
`pickDocument`, `new{ResumeMaster,Application,ResumeOverlay,Story}`, `defaultMockConfig`, `STAGE_LABELS`.

---

## 4. AI subsystem (`lib/ai/`)

**Nine tasks** (`tasks.ts` `AI_TASKS`), each with a default model + `structured` (JSON) flag. Routing:
`modelForTask(config, task) = config.modelOverrides[task] ?? TASK_META[task].defaultModel` (user override wins).

| task | service fn | structured | default model |
|---|---|---|---|
| `fieldMapping` | `mapFields` | ✓ | `openai/gpt-4o-mini` |
| `jdParsing` | `parseJobDescription` | ✓ | `openai/gpt-4o-mini` |
| `profileExtract` | `extractProfile` | ✓ | `openai/gpt-4o-mini` |
| `mockFeedback` | `scoreAnswer` | ✓ | `openai/gpt-4o-mini` |
| `resumeTailoring` | `tailorResume` | ✓ | `anthropic/claude-3.5-sonnet` |
| `interviewBrief` | `generateBrief` | ✓ | `anthropic/claude-3.5-sonnet` |
| `compatibility` | `checkCompatibility` | ✓ | `anthropic/claude-3.5-sonnet` |
| `coverLetter` | `streamCoverLetter` | ✗ stream | `anthropic/claude-3.5-sonnet` |
| `mockInterview` | `streamMockTurn` | ✗ stream | `anthropic/claude-3.5-sonnet` |

- **`client.ts`** — env-agnostic OpenAI-compatible client. `streamChat(config, apiKey, req, opts?, signal?)` is
  an `AsyncGenerator<StreamEvent>` where `StreamEvent = {delta} | {usage} | {done}`. POSTs `${baseUrl}/chat/completions`
  with `stream:true, stream_options:{include_usage:true}`. `parseSse` splits on `\n\n`, reads `choices[0].delta.content`,
  `[DONE]` sentinel ends. Retry (`DEFAULT_RETRY`: 3×, 600ms base, 90s timeout, exp backoff + jitter) happens **only before
  first byte**; a started stream is never replayed. Dual-abort (external `signal` ∪ timeout). `completeChat` drains to `{text, usage}`.
- **`service.ts`** — one fn per task; composes client+prompts+decoders. All state via `AiContext {config, apiKey, templates}` (pure w.r.t. storage). Per-call temperatures hard-coded (parsing/mapping 0.1, compatibility 0.2, feedback 0.3, tailoring 0.4, brief 0.5, cover 0.7, mock 0.8).
- **`prompts.ts`** — `PromptTemplate {taskId, systemScaffold (SYSTEM-owned output contract, not editable), instructionBody (user-editable tone), userTemplate, isModified}`. `assembleMessages` → `{system: scaffold + rendered instructionBody, user: rendered userTemplate}`. Vars are `{{dotted.path}}` resolved against `VarScope` (`renderTemplate`, `resolvePath`, `templateVars`); missing → `''`. `DEFAULT_TEMPLATES`; `defaultTemplate(id)` = structuredClone (the reset primitive).
- **`providers.ts`** — `ProviderId = 'openrouter'|'deepseek'|'custom'`. `PROVIDER_PRESETS` (base URL, host pattern, docs, popular models, extra headers). `ProviderConfig {provider, baseUrl, modelOverrides}`. `headersFor(config, apiKey)` = `Content-Type` + `Authorization: Bearer` + preset extra headers; key only ever in the header. OpenRouter adds `HTTP-Referer`/`X-Title`.
- **`decoders.ts`** — defensive coercion of parsed JSON → domain shapes (clamp scores 0–100, filter string arrays, default enums). Throws `AiError{kind:'parse'}` on non-object.
- **`json.ts`** — `extractJson(raw)` strips ```` ```json ```` fences or first balanced `{…}`; throws retryable `parse` error.
- **`cost.ts`** — static `MODEL_PRICES` (USD/1M tokens, conservative `FALLBACK_PRICE {3,15}`), `estimateTokens` (~len/4), `costOf(model, usage)` (actuals from provider `Usage`), immutable `SpendLedger` via `recordSpend`.
- **`errors.ts`** — `AiError` with `kind` ∈ 11 (`auth, rate_limit, insufficient_credit, bad_request, not_found, server, timeout, network, aborted, parse, unknown`), `retryable`, `userMessage` getter, `toShape()` (key-free, for port transport). `classifyStatus(status, body)`, `fromThrown(err)`.

---

## 5. Messaging (`lib/messaging/` — the trust boundary contract)

Two channels, both discriminated by a `type` field.

**A. Worker port (`PORT_NAME = 'copilot'`, long-lived, key-bearing)** — `messaging/protocol.ts`. **One fresh port per
request**, correlated by `id` (`Envelope = {id} & ClientRequest`); port disconnects on completion so the worker can idle.
Client helpers in `messaging/client.ts`: `callWorker(req)` (one-shot, resolves on `result`/rejects on `error`|disconnect),
`streamWorker(req, onChunk)` → `StreamHandle {done, cancel}`.
- Streaming requests: `coverLetter {scope}`, `mockTurn {scope, transcript}`.
- One-shot requests → results (`OneShotResults` map): `validateKey → {ok, models?}`, `tailorResume → TailoringResult`,
  `generateBrief → BriefResult`, `scoreAnswer → FeedbackResult`, `checkCompatibility → CompatibilityResult`,
  `parseJD → Record`, `extractProfile → Record`, `mapFields → Record<string,string>` (ref→fieldKey),
  `getAutofillResume → ResumeDocument|null`, `getSpend → SpendLedger`, `cancel → {cancelled}`.
- Worker→client `WorkerMessage` (all carry `id`): `chunk` | `usage` | `done` | `result` | `error{AiErrorShape}`.

**B. Runtime one-shot (`chrome.runtime.sendMessage`, non-AI)** — `content/protocol.ts`. `RuntimeRequest = SubmitDetected | PillRequest`.
- UI→content (`ContentRequest`): `copilot:detect|autofill|capture|parseJob` → typed `ContentResponse`.
- content→bg: `copilot:submitDetected {posting}` (stashes `PendingCapture` under `PENDING_CAPTURE_KEY`, sets badge).
- pill→bg (`PillRequest`): `copilot:pill:getState|addJob|getAutofillSource|checkCompatibility|openJob`.

---

## 6. Autofill (`lib/autofill/`)

Pipeline `runAutofill(source: ResumeDocument, {root?, aiMapper?})` in `engine.ts`:
1. **`scanForm`** (`dom.ts`) → `FieldDescriptor[]` + ref→element `Map` (`ref = f${i}`; skips hidden/submit/button/password/disabled/aria-hidden).
2. **`mapForm`** (`heuristics.ts`) — 3-tier first-match-wins: (a) `autocomplete` token / `type=email|tel` → `high`; (b) text signals (label+aria+name+id+placeholder) vs ordered `PATTERNS` (specific before generic) → `medium`; (c) none → drop to `ambiguous`. Dedupes claimed keys.
3. **AI fallback** — only if `aiMapper` given AND `ambiguous.length>0`. Sends `stripSkeleton(ambiguous)` (only `ref/tag/type/label/placeholder/name` — no values, no nodes) + `ALL_FIELD_KEYS` to the model. Reply re-validated against the **closed `FieldKey` vocabulary** (`ALL_FIELD_KEYS.includes`). Any throw (incl. "no key") swallowed → heuristics-only.
4. **`resolveField`** (`fields.ts`) — maps each `FieldKey` → value from the `ResumeDocument` (17 keys: fullName, firstName, lastName, email, phone, location, city, linkedin, github, portfolio, website, summary, currentCompany, currentTitle, workAuthorization, requiresSponsorship).
5. **`applyFills`** — `setValueReactSafe` (native prototype `value` setter + bubbling `input`+`change` events; frameworks ignore `el.value=`), flashes filled fields violet for HITL transparency.

Returns `AutofillReport {filled, total, heuristicCount, aiCount, detail[]}`. `detectFillable(root)` = cheap count for the passive badge.

---

## 7. JD parsing (`lib/parse/` + `lib/content/capture.ts`)

`parsePage(doc, url)` (`sites.ts`) → `ParsedJob {title, company, location, description, salary, employmentType, postedAt, sourceUrl, source}`.
Strategy order, first non-empty per field wins:
1. **JSON-LD** `JobPosting` (`jsonLdJobPostings` → `fromJsonLd`) — most stable.
2. **Site adapter** (embedded `<script>` state, then DOM selectors), wrapped in try/catch. Adapters: **LinkedIn, Indeed, Glassdoor, Greenhouse, Lever**. Unknown host → `source='generic'`.
3. **Generic** — OG/`<title>` meta, then `densestText(doc)` (length × (1−linkDensity) prose scoring).

`extract.ts` is the **isolated-world-safe** primitive layer (DOM text + JSON-LD + embedded-`<script>` JSON only — never
reads page `window.*`, so it's safe from content-script isolation). `content/capture.ts` wraps `parsePage` into
`CapturedPosting` for the tracker. `isUseful(job)` = title present OR description > 50 chars.

**Note:** the content-script allowlist (`entrypoints/content.ts`) is broader than the parser set — LinkedIn, Indeed,
Glassdoor, `boards.greenhouse.io`, `*.lever.co`, `*.ashbyhq.com`, `*.myworkdayjobs.com`, `*.workable.com`. Ashby/Workday/Workable
get autofill + capture but fall to generic JD parsing (no dedicated adapter yet).

---

## 8. Storage (`lib/storage/`)

**Dexie DB `job-seeker-copilot`** (`db.ts`, class `CopilotDB`), 6 versions. Current effective schema (all PK `id`):

| Table | Key / indexes | Entity |
|---|---|---|
| stories | `++id, createdAt, *tags` | Story |
| resumeMasters | `++id, updatedAt` | ResumeMaster |
| resumeOverlays | `++id, applicationId` | ResumeOverlay |
| coverLetters | `++id, applicationId` | CoverLetter |
| voiceProfiles | `++id` | VoiceProfile |
| applications | `++id, stage, company, updatedAt` | Application |
| jdSnapshots | `++id, applicationId` | JDSnapshot |
| interviewBriefs | `++id, applicationId` | InterviewBrief |
| mockSessions | `++id, applicationId` | MockSession |
| compatibilityReports | `++id, applicationId` | CompatibilityReport |

Migration history: v2 adds compatibilityReports; v3 reindexes stories by createdAt; v4 converts legacy flat
résumé content → structured `ResumeDocument` (`migrations.ts`); v5 backfills overlay name; **v6 drops the `profile` table**
(résumés become the single source of truth). Adding a table/index or reshaping a row = a **new `db.version(N)`** — never edit a shipped version.

- **`repos.ts`** — typed CRUD, one object per entity (`applicationRepo`, `storyRepo`, `resumeRepo`, `coverLetterRepo`, `voiceRepo`, `jdRepo`, `briefRepo`, `mockRepo`, `compatibilityRepo`). Consumers never touch Dexie directly. Notables: `applicationRepo.remove` cascades child deletes in a txn; `resumeRepo` manages the pinned `defaultResumeId` via `configStore`; `upsert*` stamp `updatedAt`.
- **`vault.ts`** — `keyVault {get,set,clear,has}` stores the BYOK key **alone** under `chrome.storage.local['vault.apiKey']`. `maskKey` = last-4. Never in Dexie, never in a backup.
- **`store.ts`** — `configStore` over 5 `chrome.storage.local` keys (worker reads config without opening IDB): `cfg.provider` (ProviderConfig), `cfg.templates` (per-task PromptTemplate, merged w/ defaults), `cfg.ui` (`UiSettings`: theme, tracker view, toggles, floating-pill enable/position, `jobParseMode`, `lastView`, `defaultResumeId`), `cfg.onboarding`, `cfg.spend` (SpendLedger). `onChange(cb)` wraps `storage.onChanged`.
- **`crypto.ts`** — export-only AES-GCM (256-bit, non-extractable) + PBKDF2-SHA256 (310k iters, 16-byte salt, 12-byte IV). `encryptBundle(payload, passphrase) → EncryptedBundle` (magic `JSCBUNDLE`, v1), `decryptBundle<T>` (wrong pass/tamper → `DecryptError`), `isEncryptedBundle`.
- **`backup.ts`** — `gatherBackup` bundles all 10 tables + `{provider, templates, ui}` config (`BackupPayload`). `exportEncrypted` / `importEncrypted` (destructive `restorePayload`: clear + bulkAdd in one txn). **The key and spend ledger are never included.** At-rest = plaintext by design (OS-trust); only bundles that leave the machine are encrypted.

---

## 9. Background worker (`lib/background/`)

`startBackground()` (idempotent) registers: `runtime.onConnect` (port dispatch), `runtime.onMessage` (submit-detect +
`pill:*`), `sidePanel.setPanelBehavior({openPanelOnActionClick})`, `onInstalled` (open options + schedule reminders),
`alarms.onAlarm → handleAlarm`, startup `scheduleAllReminders`.
- **Port dispatch**: per-connection `Map<id, AbortController>`; `dispatch` splits streaming (`handleStream` → `relayStream`)
  vs one-shot (`handleOneShot` switch over the AI tasks); `cancel` aborts by id; disconnect aborts all. Errors → `AiError.toShape()`.
- **Metering**: `buildContext()` loads provider config + templates + key (throws `auth` AiError if no key);
  `runMeteredAi(task, run)` records usage → `configStore.setSpend(recordSpend(...))`.
- **Pill/side-panel glue**: `pillState/pillAddJob/pillAutofillSource/pillCompatibility`, `openAppInSidePanel` (queues
  `SIDEPANEL_ROUTE_KEY` then `sidePanel.open`), `validateKey` (probes `/models`, falls back to a 1-token chat).
- **`reminders.ts`** — `scheduleAllReminders` rebuilds `chrome.alarms` from each app's `nextActionAt`
  (prefix `reminder:`); `handleAlarm` raises a `chrome.notifications`.

---

## 10. UI (`src/ui/`)

**Data flow.** Reads: Dexie repos via **`useLiveQuery(querier, deps, initial)`** (Dexie `liveQuery`; `undefined`=loading).
Config/prefs via **`useStore`** / `configStore.onChange`. Writes/AI: repos directly, or the worker via
`callWorker`/`streamWorker`. Theme via **`useTheme`** (+ `mount.ts` sets `<html data-theme>` pre-paint to kill flash).

**Design system** (`components/`): `primitives.tsx` — `Button, Spinner, Badge, Field, EmptyState, Modal, Tabs<T>,
ScoreRing, Meter, Callout, IconTile, Skeleton, ConfirmDialog, Menu/MenuItem, SaveStatus`. **No `Card` component — cards
are the CSS class `.card`** (`theme.css` holds tokens: `--accent`, `--stage-*`, `--s-*`, `--fs-*`). `layout.tsx` —
`ViewHeader`, `Section`. `Icon.tsx` — factory stroke SVGs. `CompanyLogo` (favicon → hued monogram). `toast.tsx` —
`ToastProvider`/`useToast`. `components/resume/` — the résumé editing widgets (`ResumeDocumentPanel`, `ResumeEditor`,
`ResumePreview`, `ResumeExportBar` + `useResumeExport`, `ExperienceCard`, `EducationCard`, `LinksEditor`, `TagEditor`).

**`ui/lib`:** `jobs.ts` (`addJobFromActiveTab(mode)` add-job flow + `refineWithAi`), `score.ts` (`scoreColor`, `verdict`),
`tabs.ts` (`getActiveTab`, `sendToContent` w/ activeTab injection, `openSidePanel`, `canInject`), `testIds.ts`
(deterministic `data-testid` slugs), `time.ts` (`formatRelative`).

**App shells** (each = `<ToastProvider><XInner/></ToastProvider>` + `useTheme()`):
- **`Popup`** — 360px launcher: setup callout, pending-capture "Log this?" card, Add-job (Fast/AI toggle), Autofill, nav rows to side-panel routes, spend footer.
- **`Options`** — brand header + `<SettingsView variant="page"/>`.
- **`SettingsView`** — sections `provider|routing|prompts|spend|data|appearance` (`settings/sections/*`): Provider (BYOK key entry/validate/host-perms), Routing (per-task model overrides), Prompts (editable instructionBody over read-only scaffold, reset), Spend (ledger), Data (encrypted export/import), Appearance (theme, default parse mode, toggles).

**Side panel navigation is state-driven, not a router.** `SidePanel.tsx`: top-level `View = 'resumes'|'tracker'|'settings'`
in state, switched by an icon rail; deep links arrive via `chrome.storage.local[SIDEPANEL_ROUTE_KEY]` (`{route, ts}`,
15s freshness gate) supporting `resumes|profile`, `tracker`, `app:<id>`, `tailor`, `prep`. Under tracker, `appId != null`
→ `ApplicationView`, else `TrackerView`.
- **`TrackerView`** — board (drag-drop kanban across `STAGES` → `applicationRepo.setStage`) + list; fit map from compatibility reports; add "From page".
- **`ResumesView`** — master-résumé manager (create/import-from-file via `extractProfile`/duplicate/delete/star-default); `ResumeMasterEditor` uses `ResumeDocumentPanel`.
- **`ApplicationView`** — per-app workbench. Tabs `overview|fit|resume|cover|brief|mock`. **Lazy-mount, never-unmount** (visited panels stay mounted but `hidden` so drafts/streams survive tab switches). Logic in `application/`: `useAppData`/`useAppArtifacts` (live app+JD+résumé, tab dots), `nextStep.ts` (deterministic "what now?" ladder), `mockSession.ts` (pure scorecard math). Tabs: `OverviewTab` (dashboard + JD snapshot editor), `ResumeTab` (`tailorResume` → accept/reject `DiffCard` → overlay autosave + export), `CoverLetterTab` (streamed draft + autosave), `BriefTab` (`generateBrief`), `MockTab` (phased streamed interview + per-answer `scoreAnswer` + one-session-per-app write queue), `CompatibilityTab` (`checkCompatibility` → ScoreRing + dimensions).

---

## 11. Load-bearing invariants (do not break without a deliberate decision)

1. **Key isolation.** The BYOK key lives only in worker memory (loaded from `keyVault`). Never send it to a content
   script, never write it to Dexie, never put it in a `BackupPayload`, never log it, never place it in an `AiError`.
2. **No auto-submit, ever.** The extension fills forms; the human clicks submit. Submit/capture are *proposed*, not performed.
3. **No `<all_urls>`.** Three-tier permissions: declared allowlist + `activeTab` + optional per-site host grants. The
   invocation gesture is the human-in-the-loop checkpoint on unlisted pages.
4. **Closed autofill vocabulary.** AI field-mapping replies are re-validated against `ALL_FIELD_KEYS` before any DOM write.
   Only stripped skeletons (no values) cross to the model.
5. **Isolated-world-safe parsing.** `lib/parse/extract.ts` reads DOM/JSON-LD only, never page `window.*`.
6. **Immutable JD history.** `JDSnapshot` is captured at apply time; later site edits don't rewrite it.
7. **Overlay = delta.** `ResumeOverlay` stores diffs (+ optional `editedDocument`), never a full résumé copy; accepted diffs *are* the overlay.
8. **Retries never replay a started stream.** Backoff only before the first byte (`client.ts`).
9. **Dexie versions are append-only.** New schema = new `db.version(N)` + migration; never mutate a shipped version.
10. **At-rest plaintext is intentional** (OS-trust); only export bundles are encrypted. Keep marketing/store copy as
    "local-only, never transmitted" — *not* "encrypted at rest."

---

## 12. Conventions & tooling

- **Stack:** WXT (MV3 entrypoints, Vite) · Preact (`preact/compat` aliased to react) · Dexie · TypeScript strict · Bun · Vitest.
  Runtime deps kept minimal: `preact`, `dexie`, `pdf-lib`, `pdfjs-dist`, `mammoth` (last three lazy-loaded).
- **TS:** `strict` + `noUncheckedIndexedAccess` + `noUnusedLocals/Parameters` + `noFallthroughCasesInSwitch`.
  No `any`, no non-null `!`. Model failures as typed values (`AiError`), fail loud.
- **This is a single WXT package, not a monorepo** — a deliberate deviation from the global constitution; do not "fix" it.
- **Tests:** unit/integration are colocated `*.test.ts(x)` in `src/` (no mocks — real Dexie via `fake-indexeddb`,
  DOM via `happy-dom`). **E2E hits the LIVE OpenRouter API** (`test/e2e/`, needs `OPENROUTER_API_KEY` in `.env`).
  Unit and e2e are **separate commands** — never bundled.
- **Commands:** `bun run dev` (Chrome + HMR) · `bun run build` / `build:firefox` / `zip` · `bun test` (unit) ·
  `bun run test:coverage` · `bun run test:e2e` (live) · `bun run compile`/`lint` (`tsc --noEmit`) · `bun run format` (prettier, 140 col, single-quote).
- **`.harness/`** — a plain Vite tab that renders `ApplicationView` at narrow width for side-panel QA outside the extension.

---

*This map is generated from a full scan of `src/` and `test/`. If you changed structure and didn't update this file,
the next reader will trust stale information — fix it in the same change (see `CLAUDE.md`).*

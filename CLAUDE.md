# CLAUDE.md — Job-Seeker Copilot

Privacy-first Chrome **MV3** extension (WXT · Preact · Dexie · strict TypeScript · Bun). BYOK AI, no
backend, human always in the loop. Product intent lives in [`PRD.md`](./PRD.md).

## Start here

**Read [`ARCHITECTURE.md`](./ARCHITECTURE.md) before implementing or refactoring.** It is the
navigational map — module responsibilities, the data model, the messaging/trust-boundary contract,
the storage schema, and the load-bearing invariants. Reading it beats re-scanning `src/` (133 files)
and keeps you from re-deriving what's already documented. To locate code, use its "Where things live"
map (§2) rather than broad searches.

## ⚠️ Keep `ARCHITECTURE.md` current — this is a hard rule

**After any *major* change, update `ARCHITECTURE.md` in the same change (same commit/PR).** A stale map
is worse than none: the next session will trust it and be wrong. Treat the doc as part of the diff, not
a follow-up.

A change is **major** (→ update the doc) when it:
- adds/removes/renames a module or directory under `src/lib` or `src/ui`, or changes what one is responsible for;
- changes the **domain model** (`lib/domain/types.ts`) — new/removed/reshaped entity or field (update §3);
- adds a **Dexie migration** or changes the schema (`lib/storage/db.ts`) — new `db.version(N)` (update §8);
- adds/removes/renames an **AI task**, its default model, or changes routing/prompt structure (update §4);
- changes the **messaging protocol** (`lib/messaging/` or `lib/content/protocol.ts`) — new request/response type (update §5);
- adds a **UI surface, side-panel view, or application tab**, or changes the navigation model (update §10);
- adds/removes a **runtime dependency**, changes permissions/allowlist, or touches a **load-bearing invariant** (§11);
- changes build/test **commands** or conventions (update §12).

Cosmetic edits, bug fixes with no structural change, and test-only changes do **not** require a doc update.
When unsure, err toward updating. If you touched structure and the map now disagrees with the code, the
map is a bug — fix it. (If the change also outdates `README.md` or `PRD.md`, update those too.)

## Invariants you must not break

These are enforced throughout the codebase (full list + rationale in `ARCHITECTURE.md` §11):
1. The BYOK **key lives only in the background worker** — never in a content script, Dexie, a backup, a log, or an error payload.
2. **No auto-submit, ever** — the extension fills; the human submits. Submit/capture are proposed, not performed.
3. **No `<all_urls>`** — three-tier permissions (allowlist + `activeTab` + optional per-site grants).
4. AI field-map replies are re-validated against the **closed `FieldKey` vocabulary**; only stripped skeletons (no values) cross to the model.
5. **Dexie versions are append-only** — new schema means a new `db.version(N)` + migration; never edit a shipped version.
6. At-rest storage is **plaintext by design** (OS-trust); only export bundles are encrypted. Positioning is "local-only, never transmitted" — not "encrypted at rest."

## Commands (Bun)

```bash
bun run dev            # Chrome + HMR (WXT)          bun run build         # → .output/chrome-mv3
bun test               # unit/integration (no net)   bun run build:firefox # Firefox MV3
bun run test:coverage  # V8 coverage                 bun run zip           # Web Store zip
bun run test:e2e       # LIVE OpenRouter (needs .env) bun run compile       # tsc --noEmit (== lint)
bun run format         # prettier (140 col, single-quote, semi)
```

## Conventions

- **TypeScript, maximum strictness.** No `any`, no non-null `!`. Model failures as typed values (`AiError`), fail loud. Path alias `@/` → `src/`. ESM only.
- **Fewest lines that read clearly.** Lean functional/immutable; pure functions in `lib/*`, side effects at the edges (worker, hooks, repos). Comment the *why*, not the *what*.
- **Tests guard regressions; do not mock.** Unit/integration are colocated `*.test.ts(x)` in `src/` using real Dexie (`fake-indexeddb`) + `happy-dom`. **E2E hits the live OpenRouter API** (`test/e2e/`) and is a **separate command** — never bundle unit and e2e into one run.
- **This is a single WXT package, not a monorepo** — a deliberate, intentional deviation from the global constitution. Do not "fix" it into `@scope/*` packages.
- **Git:** Conventional Commits (`feat:`/`fix:`/`chore:`/`refactor:`/`docs:`). Work on a branch; commit only when asked.

## Design guardrails (from prior product decisions)

- Résumés are the **single source of truth** — there is no separate `Profile` entity (folded in; the `profile` table was dropped at Dexie v6). EEO answers ride on each `ResumeDocument`.
- `ResumeOverlay` is a **delta** (accepted diffs, optional edited doc), never a full copy.
- `ApplicationView` uses **lazy-mount / never-unmount** tabs so in-progress drafts and streams survive tab switches — don't unmount panels.
- Tailoring is **diff-to-approve** (per-change accept/reject) — this is also the fabrication guardrail. Don't replace it with silent whole-résumé rewrites.

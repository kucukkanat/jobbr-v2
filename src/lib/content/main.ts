/**
 * Content script controller (PRD §5 tier 1 + §8). Runs on the curated allowlist
 * (declared) and on demand via activeTab. Responsibilities:
 *  - Respond to autofill / detect / capture requests from the UI.
 *  - Passively auto-detect a submission and propose "Log this?" (never silent).
 *
 * It NEVER holds the key. AI help (ambiguous field mapping) is routed through
 * the worker via the messaging client.
 */

import { runAutofill, detectFillable } from '@/lib/autofill/engine';
import { capturePosting, parseJob } from './capture';
import { callWorker } from '@/lib/messaging/client';
import { emptyResumeDocument } from '@/lib/domain/factories';
import type { ContentRequest, ContentResponse, PillRequest, PillResponse, PillState, SubmitDetected } from './protocol';
import type { FieldKey } from '@/lib/autofill/fields';
import type { UiSettings } from '@/lib/storage/store';

const UI_KEY = 'cfg.ui';
const PILL_ID = 'jobbr-floating-pill';
const STARTED_KEY = '__jobbrContentStarted';
const DEFAULT_POS = { x: 24, y: 96 };
const PILL_MARGIN = 8;
const FALLBACK_PILL_SIZE = { width: 96, height: 48 };
const URL_POLL_INTERVAL_MS = 500;
const ROUTE_SETTLE_REFRESH_MS = 750;
let routeRefreshTimer: number | null = null;

export interface PillViewState {
  status: string;
  busy: boolean;
}

type HistoryStateMethod = (data: unknown, unused: string, url?: string | URL | null) => void;

async function handleAutofill(): Promise<ContentResponse> {
  const resume = (await callWorker({ type: 'getAutofillResume' })) ?? emptyResumeDocument();
  const report = await runAutofill(resume, {
    aiMapper: async (skeleton, vocabulary) => {
      const map = await callWorker({
        type: 'mapFields',
        scope: { formSkeleton: skeleton, vocabulary: vocabulary as FieldKey[] },
      });
      return map;
    },
  });
  return { ok: true, type: 'autofill', report };
}

async function sendPill(req: PillRequest): Promise<PillResponse> {
  return chrome.runtime.sendMessage(req);
}

async function getUi(): Promise<Partial<UiSettings>> {
  const res = await chrome.storage.local.get(UI_KEY);
  return (res[UI_KEY] as Partial<UiSettings> | undefined) ?? {};
}

function clampPosition(
  pos: { x: number; y: number },
  size: { width: number; height: number } = FALLBACK_PILL_SIZE,
): { x: number; y: number } {
  const maxX = Math.max(PILL_MARGIN, window.innerWidth - size.width - PILL_MARGIN);
  const maxY = Math.max(PILL_MARGIN, window.innerHeight - size.height - PILL_MARGIN);
  return {
    x: Math.max(PILL_MARGIN, Math.min(maxX, pos.x)),
    y: Math.max(PILL_MARGIN, Math.min(maxY, pos.y)),
  };
}

function hostSize(host: HTMLElement): { width: number; height: number } {
  const rect = host.getBoundingClientRect();
  return {
    width: rect.width > 0 ? rect.width : FALLBACK_PILL_SIZE.width,
    height: rect.height > 0 ? rect.height : FALLBACK_PILL_SIZE.height,
  };
}

async function savePillPosition(pos: { x: number; y: number }): Promise<void> {
  const ui = await getUi();
  await chrome.storage.local.set({ [UI_KEY]: { ...ui, floatingPillPosition: clampPosition(pos) } });
}

/**
 * Turn the overlay off from the pill itself. Persists the choice so it stays hidden
 * across reloads; the side panel toggle (and its storage listener) can bring it back.
 */
async function dismissPill(): Promise<void> {
  const ui = await getUi();
  await chrome.storage.local.set({ [UI_KEY]: { ...ui, floatingPillEnabled: false } });
  removePill();
}

async function loadPillState(sourceUrl = location.href): Promise<PillState | null> {
  try {
    const res = await sendPill({ type: 'copilot:pill:getState', sourceUrl });
    return res.ok && res.type === 'pillState' ? res.state : null;
  } catch {
    return null;
  }
}

function removePill(): void {
  document.getElementById(PILL_ID)?.remove();
}

function scoreColor(score: number | null): string {
  if (score == null) return 'rgba(148, 163, 184, .72)';
  if (score >= 80) return '#22c55e';
  if (score >= 60) return '#f59e0b';
  return '#ef4444';
}

function renderScoreButton(score: number | null): string {
  const angle = Math.max(0, Math.min(100, score ?? 0)) * 3.6;
  const label = score == null ? 'Calculate compatibility' : `Recalculate compatibility. Current score ${score}/100.`;
  return `
        <button class="score" data-role="score" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">
          <span class="score-donut" aria-hidden="true" style="--score-angle: ${angle}deg; --score-color: ${scoreColor(score)};"></span>
          <span>Recalculate</span>
        </button>`;
}

/**
 * Autofill is a single disclosure: the button opens a menu to pick which résumé
 * fills the form, so the picker and the action aren't shown side by side.
 */
function renderAutofill(sources: PillState['sources']): string {
  const options = sources.length
    ? sources
        .map(
          (s) =>
            `<button class="menu-item" type="button" role="menuitem" data-role="resume-option" data-source-id="${escapeHtml(s.id)}">${escapeHtml(s.name)}</button>`,
        )
        .join('')
    : '<span class="menu-empty">Create a résumé first</span>';
  return `
        <details class="autofill-menu" data-role="autofill-menu">
          <summary class="autofill" data-role="autofill">Autofill</summary>
          <div class="menu" role="menu">${options}</div>
        </details>`;
}

export function renderPill(root: ShadowRoot, state: PillState, view: PillViewState): void {
  const tracked = state.trackedJob;
  const score = state.compatibilityScore;
  root.innerHTML = `
    <style>
      :host { all: initial; }
      .pill {
        display: grid;
        grid-template-columns: 28px minmax(0, 1fr) minmax(122px, 168px);
        align-items: center;
        gap: 7px;
        /* Hug the controls rather than stretch to the cap: a fixed 1fr width left
           the middle column absorbing dead space. Cap only guards tiny viewports. */
        width: fit-content;
        max-width: min(92vw, 720px);
        box-sizing: border-box;
        padding: 8px;
        border: 1px solid rgba(148, 163, 184, .32);
        border-radius: 999px;
        background: rgba(15, 23, 42, .94);
        color: #f8fafc;
        box-shadow: 0 14px 42px rgba(15, 23, 42, .26);
        font: 12px/1.2 ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        backdrop-filter: blur(12px);
      }
      .handle {
        display: grid;
        place-items: center;
        width: 28px;
        height: 30px;
        box-sizing: border-box;
        border: 1px solid rgba(226, 232, 240, .22);
        cursor: grab;
        user-select: none;
        border-radius: 999px;
        background: rgba(99, 102, 241, .24);
      }
      .handle:active { cursor: grabbing; }
      .handle::before {
        content: '';
        width: 14px;
        height: 18px;
        background-image: radial-gradient(circle, #e0e7ff 1.35px, transparent 1.6px);
        background-size: 7px 6px;
        background-position: center;
      }
      .actions {
        display: grid;
        grid-template-columns: minmax(0, 1fr) 142px;
        align-items: center;
        justify-content: start;
        gap: 6px;
        min-width: 0;
      }
      .actions[data-tracked="false"] { grid-template-columns: 78px minmax(0, 1fr); }
      button, summary.autofill {
        height: 30px;
        box-sizing: border-box;
        border: 1px solid rgba(226, 232, 240, .22);
        border-radius: 999px;
        background: rgba(255, 255, 255, .08);
        color: #f8fafc;
        font: inherit;
      }
      button {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 7px;
        min-width: 0;
        padding: 0 10px;
        cursor: pointer;
        font-weight: 650;
      }
      button:hover { background: rgba(255, 255, 255, .15); }
      button.primary { background: #7c3aed; border-color: #8b5cf6; }
      button[disabled] { cursor: wait; opacity: .68; }
      button.add { width: 78px; }
      /* Autofill is a disclosure: the button reveals a résumé picker instead of
         sitting next to an always-on dropdown. */
      .autofill-menu { position: relative; min-width: 0; }
      summary.autofill {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 7px;
        width: 100%;
        padding: 0 10px;
        list-style: none;
        cursor: pointer;
        font-weight: 650;
        user-select: none;
      }
      summary.autofill::-webkit-details-marker { display: none; }
      summary.autofill::after {
        content: '';
        width: 0;
        height: 0;
        border-left: 4px solid transparent;
        border-right: 4px solid transparent;
        border-top: 5px solid currentColor;
        opacity: .75;
      }
      summary.autofill:hover { background: rgba(255, 255, 255, .15); }
      details[open] > summary.autofill::after { transform: rotate(180deg); }
      .autofill-menu.is-busy { opacity: .68; pointer-events: none; }
      .menu {
        position: absolute;
        top: calc(100% + 6px);
        left: 0;
        z-index: 1;
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 100%;
        max-width: 260px;
        max-height: 220px;
        overflow-y: auto;
        padding: 5px;
        border: 1px solid rgba(148, 163, 184, .32);
        border-radius: 12px;
        background: rgba(15, 23, 42, .98);
        box-shadow: 0 14px 42px rgba(15, 23, 42, .4);
      }
      .menu-item {
        height: auto;
        min-height: 30px;
        width: 100%;
        justify-content: flex-start;
        padding: 6px 10px;
        border-color: transparent;
        border-radius: 8px;
        text-align: left;
        white-space: normal;
        font-weight: 550;
      }
      .menu-item:hover { background: rgba(255, 255, 255, .15); }
      .menu-empty { padding: 6px 10px; color: #cbd5e1; }
      .score { width: 142px; }
      .score-donut {
        position: relative;
        flex: 0 0 auto;
        width: 16px;
        height: 16px;
        border-radius: 999px;
        background: conic-gradient(var(--score-color) var(--score-angle), rgba(148, 163, 184, .28) 0);
      }
      .score-donut::after {
        content: '';
        position: absolute;
        inset: 4px;
        border-radius: inherit;
        background: rgba(15, 23, 42, .94);
      }
      .meta {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 5px;
        min-width: 0;
        overflow: hidden;
        color: #cbd5e1;
        white-space: nowrap;
      }
      .badge {
        border: 1px solid rgba(34, 197, 94, .55);
        border-radius: 999px;
        padding: 4px 7px;
        color: #bbf7d0;
      }
      .status { max-width: 120px; overflow: hidden; text-overflow: ellipsis; }
      .close {
        flex: 0 0 auto;
        width: 24px;
        height: 24px;
        padding: 0;
        border-radius: 999px;
        font-size: 13px;
        line-height: 1;
        color: #cbd5e1;
      }
      .close:hover { background: rgba(248, 113, 113, .22); border-color: rgba(248, 113, 113, .5); color: #fecaca; }
      @media (max-width: 760px) {
        .pill {
          grid-template-columns: 28px minmax(0, 1fr);
          grid-template-areas:
            "handle meta"
            "actions actions";
          width: min(92vw, 420px);
          border-radius: 18px;
        }
        .handle { grid-area: handle; }
        .meta { grid-area: meta; justify-content: flex-end; }
        .status { max-width: none; }
        .actions {
          grid-area: actions;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          width: 100%;
        }
        .actions[data-tracked="false"] { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        button.add, .autofill-menu, .score { width: 100%; }
      }
    </style>
    <div class="pill" part="pill">
      <button class="handle" type="button" data-role="drag" aria-label="Drag Jobbr pill" title="Drag Jobbr pill"></button>
      <div class="actions" data-tracked="${tracked ? 'true' : 'false'}">
        ${tracked ? '' : '<button class="primary add" data-role="add">Add job</button>'}
        ${renderAutofill(state.sources)}
        ${tracked ? renderScoreButton(score) : ''}
      </div>
      <div class="meta">
        ${tracked ? '<span class="badge">Tracked</span>' : ''}
        <span class="status" data-role="status">${escapeHtml(view.status)}</span>
        <button class="close" type="button" data-role="close" aria-label="Turn off Jobbr overlay" title="Turn off Jobbr overlay">✕</button>
      </div>
    </div>
  `;

  const add = root.querySelector<HTMLButtonElement>('[data-role="add"]');
  const scoreBtn = root.querySelector<HTMLButtonElement>('[data-role="score"]');
  const close = root.querySelector<HTMLButtonElement>('[data-role="close"]');
  const autofillMenu = root.querySelector<HTMLDetailsElement>('[data-role="autofill-menu"]');
  const buttons = [add, scoreBtn].filter((b): b is HTMLButtonElement => b != null);
  for (const b of buttons) b.disabled = view.busy;
  // The disclosure has no disabled attribute — block interaction while busy via CSS.
  if (autofillMenu && view.busy) autofillMenu.classList.add('is-busy');

  add?.addEventListener('click', () => void addJob());
  for (const opt of root.querySelectorAll<HTMLButtonElement>('[data-role="resume-option"]')) {
    opt.addEventListener('click', () => void autofillFrom(opt.dataset.sourceId ?? ''));
  }
  scoreBtn?.addEventListener('click', () => void calculateCompatibility());
  // Dismiss stays enabled even while busy — turning the overlay off is always available.
  close?.addEventListener('click', () => void dismissPill());
  wireDrag(root);
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] ?? ch);
}

async function refreshPill(status = ''): Promise<void> {
  const sourceUrl = location.href;
  const ui = await getUi();
  if (sourceUrl !== location.href) return;
  if (ui.floatingPillEnabled === false) {
    removePill();
    return;
  }
  const state = await loadPillState(sourceUrl);
  if (sourceUrl !== location.href) return;
  if (!state?.enabled) {
    removePill();
    return;
  }
  let host = document.getElementById(PILL_ID);
  if (!host) {
    host = document.createElement('div');
    host.id = PILL_ID;
    host.style.position = 'fixed';
    host.style.zIndex = '2147483647';
    host.style.left = `${ui.floatingPillPosition?.x ?? DEFAULT_POS.x}px`;
    host.style.top = `${ui.floatingPillPosition?.y ?? DEFAULT_POS.y}px`;
    host.attachShadow({ mode: 'open' });
    document.documentElement.append(host);
  }
  if (!host.shadowRoot) return;
  renderPill(host.shadowRoot, state, {
    status: status || (state.trackedJob ? 'Already in tracker' : 'Ready on this page'),
    busy: false,
  });
  const current = {
    x: Number.parseFloat(host.style.left) || DEFAULT_POS.x,
    y: Number.parseFloat(host.style.top) || DEFAULT_POS.y,
  };
  const clamped = clampPosition(current, hostSize(host));
  host.style.left = `${clamped.x}px`;
  host.style.top = `${clamped.y}px`;
}

function scheduleRouteRefresh(): void {
  void refreshPill();
  if (routeRefreshTimer != null) window.clearTimeout(routeRefreshTimer);
  routeRefreshTimer = window.setTimeout(() => {
    routeRefreshTimer = null;
    void refreshPill();
  }, ROUTE_SETTLE_REFRESH_MS);
}

export function makeUrlChangeHandler(readUrl: () => string, onChange: () => void): () => boolean {
  let currentUrl = readUrl();
  return () => {
    const nextUrl = readUrl();
    if (nextUrl === currentUrl) return false;
    currentUrl = nextUrl;
    onChange();
    return true;
  };
}

function wrapHistoryMethod(method: HistoryStateMethod, onChange: () => void): HistoryStateMethod {
  return function wrappedHistoryMethod(this: History, data: unknown, unused: string, url?: string | URL | null): void {
    method.call(this, data, unused, url);
    queueMicrotask(onChange);
  };
}

function armUrlChangeDetection(): void {
  const checkUrl = makeUrlChangeHandler(() => location.href, scheduleRouteRefresh);
  history.pushState = wrapHistoryMethod(history.pushState, checkUrl);
  history.replaceState = wrapHistoryMethod(history.replaceState, checkUrl);
  window.addEventListener('popstate', () => {
    checkUrl();
  });
  window.addEventListener('hashchange', () => {
    checkUrl();
  });
  window.setInterval(() => {
    checkUrl();
  }, URL_POLL_INTERVAL_MS);
}

function setPillBusy(root: ShadowRoot, state: PillState, status: string): void {
  renderPill(root, state, { status, busy: true });
}

async function addJob(): Promise<void> {
  const host = document.getElementById(PILL_ID);
  const root = host?.shadowRoot;
  const state = await loadPillState();
  if (!root || !state) return;
  setPillBusy(root, state, 'Adding job…');
  try {
    const res = await sendPill({ type: 'copilot:pill:addJob', posting: capturePosting() });
    if (!res.ok || res.type !== 'pillAddJob') throw new Error(res.ok ? 'Unexpected response.' : res.error);
    await refreshPill(res.created ? 'Added to tracker' : 'Already in tracker');
  } catch (e) {
    await refreshPill(e instanceof Error ? e.message : 'Could not add job');
  }
}

async function autofillFrom(sourceId: string): Promise<void> {
  const host = document.getElementById(PILL_ID);
  const root = host?.shadowRoot;
  const state = await loadPillState();
  if (!root || !state) return;
  setPillBusy(root, state, 'Filling form…');
  try {
    const res = await sendPill({ type: 'copilot:pill:getAutofillSource', sourceId: sourceId as `resume:${number}` });
    if (!res.ok || res.type !== 'pillAutofillSource') throw new Error(res.ok ? 'Unexpected response.' : res.error);
    const report = await runAutofill(res.source, {
      aiMapper: async (skeleton, vocabulary) => {
        const map = await callWorker({
          type: 'mapFields',
          scope: { formSkeleton: skeleton, vocabulary: vocabulary as FieldKey[] },
        });
        return map;
      },
    });
    await refreshPill(`Filled ${report.filled}/${report.total}`);
  } catch (e) {
    await refreshPill(e instanceof Error ? e.message : 'Autofill failed');
  }
}

async function calculateCompatibility(): Promise<void> {
  const host = document.getElementById(PILL_ID);
  const root = host?.shadowRoot;
  const state = await loadPillState();
  if (!root || !state) return;
  if (!state.trackedJob) {
    await refreshPill('Add this job first');
    return;
  }
  setPillBusy(root, state, 'Scoring…');
  try {
    const res = await sendPill({
      type: 'copilot:pill:checkCompatibility',
      appId: state.trackedJob.appId,
      posting: capturePosting(),
    });
    if (!res.ok || res.type !== 'pillCompatibility') throw new Error(res.ok ? 'Unexpected response.' : res.error);
    await refreshPill(`Score ${res.score}/100`);
  } catch (e) {
    await refreshPill(e instanceof Error ? e.message : 'Scoring failed');
  }
}

function wireDrag(root: ShadowRoot): void {
  const handle = root.querySelector<HTMLElement>('[data-role="drag"]');
  const host = document.getElementById(PILL_ID);
  if (!handle || !host || handle.dataset.dragReady === 'true') return;
  handle.dataset.dragReady = 'true';
  handle.addEventListener('pointerdown', (start) => {
    const rect = host.getBoundingClientRect();
    const offset = { x: start.clientX - rect.left, y: start.clientY - rect.top };
    handle.setPointerCapture(start.pointerId);
    const move = (e: PointerEvent) => {
      const next = clampPosition({ x: e.clientX - offset.x, y: e.clientY - offset.y }, hostSize(host));
      host.style.left = `${next.x}px`;
      host.style.top = `${next.y}px`;
    };
    const up = (e: PointerEvent) => {
      if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId);
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      void savePillPosition(clampPosition({ x: host.getBoundingClientRect().left, y: host.getBoundingClientRect().top }, hostSize(host)));
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  });
}

function handleMessage(req: ContentRequest, _sender: chrome.runtime.MessageSender, sendResponse: (r: ContentResponse) => void): boolean {
  switch (req.type) {
    case 'copilot:detect':
      sendResponse({ ok: true, type: 'detect', fillable: detectFillable(), posting: capturePosting() });
      return false;
    case 'copilot:capture':
      sendResponse({ ok: true, type: 'capture', posting: capturePosting() });
      return false;
    case 'copilot:parseJob':
      sendResponse({ ok: true, type: 'parseJob', job: parseJob() });
      return false;
    case 'copilot:autofill':
      handleAutofill()
        .then(sendResponse)
        .catch((e: unknown) => sendResponse({ ok: false, error: e instanceof Error ? e.message : String(e) }));
      return true; // async response
    default:
      return false;
  }
}

let submitArmed = true;

function onSubmitDetected(): void {
  if (!submitArmed) return;
  submitArmed = false;
  // Re-arm after a cooldown so a multi-step form doesn't spam.
  setTimeout(() => {
    submitArmed = true;
  }, 10_000);
  const msg: SubmitDetected = { type: 'copilot:submitDetected', posting: capturePosting() };
  chrome.runtime.sendMessage(msg).catch(() => {
    /* worker asleep / no receiver — fine */
  });
}

function armSubmitDetection(): void {
  // Capture-phase submit covers <form> submits.
  document.addEventListener('submit', onSubmitDetected, true);
  // Click on submit-like controls covers JS-driven flows (e.g. Easy Apply).
  document.addEventListener(
    'click',
    (e) => {
      const target = e.target as Element | null;
      const btn = target?.closest('button, [role="button"], input[type="submit"]');
      if (!btn) return;
      const text = (btn.textContent ?? '').toLowerCase();
      if (/\b(submit|apply|send application|finish)\b/.test(text)) onSubmitDetected();
    },
    true,
  );
}

export function startContentScript(): void {
  const global = globalThis as typeof globalThis & { [STARTED_KEY]?: boolean };
  if (global[STARTED_KEY]) {
    void refreshPill();
    return;
  }
  global[STARTED_KEY] = true;
  if (chrome.runtime?.onMessage) chrome.runtime.onMessage.addListener(handleMessage);
  armSubmitDetection();
  armUrlChangeDetection();
  void refreshPill();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[UI_KEY]) void refreshPill();
  });
}

/**
 * Background service worker (PRD §3). Responsibilities:
 *  - The ONLY holder of the BYOK key (read from the vault per request).
 *  - AI gateway: assembles context, calls the provider, streams over a port.
 *  - Cost accounting (records spend into the config store).
 *  - Reminders via chrome.alarms + notifications.
 *  - Wires the toolbar action to open the side panel.
 *
 * No state is parked in the worker between requests; the open port keeps it
 * alive only for the duration of a stream.
 */

import {
  PORT_NAME,
  isStreaming,
  type Envelope,
  type OneShotRequest,
  type StreamingRequest,
  type WorkerMessage,
  type ClientRequest,
} from '@/lib/messaging/protocol';
import { keyVault } from '@/lib/storage/vault';
import { configStore } from '@/lib/storage/store';
import { recordSpend } from '@/lib/ai/cost';
import { AiError } from '@/lib/ai/errors';
import { completeChat, type StreamEvent, type Usage } from '@/lib/ai/client';
import { headersFor, type ProviderId } from '@/lib/ai/providers';
import {
  checkCompatibility,
  extractProfile,
  generateBrief,
  mapFields,
  parseJobDescription,
  scoreAnswer,
  streamCoverLetter,
  streamMockTurn,
  tailorResume,
  modelForTask,
  type AiContext,
} from '@/lib/ai/service';
import type { AiTask } from '@/lib/ai/tasks';
import { applicationRepo, compatibilityRepo, jdRepo, resumeRepo } from '@/lib/storage/repos';
import { scheduleAllReminders, handleAlarm, REMINDER_ALARM_PREFIX } from './reminders';
import {
  PENDING_CAPTURE_KEY,
  type PendingCapture,
  type PillRequest,
  type PillResponse,
  type PillResumeSource,
  type RuntimeRequest,
} from '@/lib/content/protocol';
import { addOrFindPosting, findApplicationBySourceUrl, normalizeSourceUrl } from '@/lib/jobs/tracker';
import { documentIsEmpty, nowIso, pickDocument } from '@/lib/domain/factories';
import { SIDEPANEL_ROUTE_KEY } from '@/lib/navigation/routes';
import type { CapturedPosting } from '@/lib/content/capture';
import type { Application, CompatibilityReport, ID, JDSnapshot } from '@/lib/domain/types';

async function buildContext(): Promise<AiContext> {
  const [config, templates, apiKey] = await Promise.all([configStore.getProvider(), configStore.getTemplates(), keyVault.get()]);
  if (!apiKey) throw new AiError({ kind: 'auth', message: 'No API key configured', retryable: false });
  return { config, apiKey, templates };
}

async function recordUsage(model: string, usage: Usage | null): Promise<void> {
  if (!usage) return;
  const ledger = await configStore.getSpend();
  await configStore.setSpend(recordSpend(ledger, model, usage));
}

async function runAi<T>(run: (ctx: AiContext) => Promise<T>): Promise<T> {
  return run(await buildContext());
}

async function runMeteredAi<T extends { usage: Usage | null }>(task: AiTask, run: (ctx: AiContext) => Promise<T>): Promise<T> {
  const ctx = await buildContext();
  const result = await run(ctx);
  await recordUsage(modelForTask(ctx.config, task), result.usage);
  return result;
}

function appSummary(app: Application) {
  return app.id == null
    ? null
    : {
        appId: app.id,
        company: app.company,
        role: app.role,
        sourceUrl: app.sourceUrl,
      };
}

async function openAppInSidePanel(appId: ID, sender?: chrome.runtime.MessageSender): Promise<void> {
  await chrome.storage.local.set({ [SIDEPANEL_ROUTE_KEY]: { route: `app:${appId}`, ts: Date.now() } });
  const windowId = sender?.tab?.windowId;
  try {
    if (windowId != null && chrome.sidePanel?.open) await chrome.sidePanel.open({ windowId });
  } catch {
    /* opening may require a gesture; the route is still queued */
  }
}

async function resumeSources(): Promise<PillResumeSource[]> {
  const masters = await resumeRepo.listMasters();
  return masters.flatMap((m): PillResumeSource[] => (m.id == null ? [] : [{ id: `resume:${m.id}`, name: m.name || 'Untitled résumé' }]));
}

async function ensureJd(app: Application, posting: CapturedPosting): Promise<JDSnapshot | undefined> {
  if (app.jdSnapshotId != null) {
    const existing = await jdRepo.get(app.jdSnapshotId);
    if (existing?.text.trim()) return existing;
  }
  const existing = app.id == null ? undefined : await jdRepo.forApplication(app.id);
  if (existing?.text.trim()) return existing;
  if (app.id == null || !posting.jdText.trim()) return existing;
  const jdId = await jdRepo.create({
    applicationId: app.id,
    company: posting.company || app.company,
    title: posting.title || app.role,
    location: posting.location || app.location,
    text: posting.jdText,
    sourceUrl: posting.sourceUrl || app.sourceUrl,
    capturedAt: nowIso(),
  });
  await applicationRepo.update(app.id, { jdSnapshotId: jdId });
  return (await jdRepo.get(jdId)) ?? undefined;
}

async function pillState(sourceUrl: string): Promise<PillResponse> {
  const [ui, sources, app] = await Promise.all([configStore.getUi(), resumeSources(), findApplicationBySourceUrl(sourceUrl)]);
  const report = app?.id == null ? undefined : await compatibilityRepo.forApplication(app.id);
  return {
    ok: true,
    type: 'pillState',
    state: {
      enabled: ui.floatingPillEnabled,
      sources,
      trackedJob: app ? appSummary(app) : null,
      compatibilityScore: report?.overallScore ?? null,
    },
  };
}

async function pillAddJob(
  req: Extract<PillRequest, { type: 'copilot:pill:addJob' }>,
  sender?: chrome.runtime.MessageSender,
): Promise<PillResponse> {
  const { appId, created } = await addOrFindPosting(req.posting, 'saved');
  await openAppInSidePanel(appId, sender);
  return { ok: true, type: 'pillAddJob', appId, created };
}

async function pillAutofillSource(sourceId: PillResumeSource['id']): Promise<PillResponse> {
  const id = Number(String(sourceId).replace(/^resume:/, ''));
  const picked = Number.isFinite(id) ? await resumeRepo.getMaster(id) : undefined;
  // Fall back to the default résumé when the pill hasn't picked a valid source.
  const source = picked ?? (await resumeRepo.getDefault());
  if (!source) return { ok: false, error: 'Create a résumé first.' };
  return { ok: true, type: 'pillAutofillSource', source: pickDocument(source) };
}

async function pillCompatibility(req: Extract<PillRequest, { type: 'copilot:pill:checkCompatibility' }>): Promise<PillResponse> {
  const [app, resume] = await Promise.all([applicationRepo.get(req.appId), resumeRepo.getDefault()]);
  if (!app) return { ok: false, error: 'Tracked job not found.' };
  if (normalizeSourceUrl(app.sourceUrl) !== normalizeSourceUrl(req.posting.sourceUrl)) {
    return { ok: false, error: 'Save this job to the tracker before scoring it.' };
  }
  if (!resume || documentIsEmpty(resume)) return { ok: false, error: 'Create a résumé first so we can score your fit.' };
  const jd = await ensureJd(app, req.posting);
  if (!jd?.text.trim()) return { ok: false, error: 'No job description found on this page.' };

  const ctx = await buildContext();
  const model = modelForTask(ctx.config, 'compatibility');
  const res = await checkCompatibility(ctx, {
    jobDescription: jd.text,
    profile: {
      contact: resume.contact,
      summary: resume.summary,
      work: resume.work,
      education: resume.education,
      skills: resume.skills,
    },
  });
  await recordUsage(model, res.usage);
  const report: CompatibilityReport = {
    applicationId: req.appId,
    overallScore: res.overallScore,
    dimensions: res.dimensions,
    matchedStrengths: res.matchedStrengths,
    gaps: res.gaps,
    recommendations: res.recommendations,
    assumptions: res.assumptions,
    resumeId: resume.id,
    resumeName: resume.name || 'Untitled résumé',
    model,
    createdAt: nowIso(),
  };
  await compatibilityRepo.upsert(report);
  return { ok: true, type: 'pillCompatibility', appId: req.appId, score: res.overallScore };
}

async function handlePillRequest(req: PillRequest, sender?: chrome.runtime.MessageSender): Promise<PillResponse> {
  switch (req.type) {
    case 'copilot:pill:getState':
      return pillState(req.sourceUrl);
    case 'copilot:pill:addJob':
      return pillAddJob(req, sender);
    case 'copilot:pill:getAutofillSource':
      return pillAutofillSource(req.sourceId);
    case 'copilot:pill:checkCompatibility':
      return pillCompatibility(req);
    default: {
      const _exhaustive: never = req;
      return _exhaustive;
    }
  }
}

/** Validate a key by making a tiny live request against the chosen provider. */
async function validateKey(key: string, provider: ProviderId, baseUrl: string): Promise<{ ok: true; models?: string[] }> {
  const config = { provider, baseUrl, modelOverrides: {} };
  // Prefer the cheap models listing if available; fall back to a 1-token chat.
  try {
    const res = await fetch(`${baseUrl.replace(/\/$/, '')}/models`, { headers: headersFor(config, key) });
    if (res.status === 401 || res.status === 403)
      throw new AiError({ kind: 'auth', message: 'Unauthorized', status: res.status, retryable: false });
    if (res.ok) {
      const body = (await res.json().catch(() => null)) as { data?: Array<{ id?: string }> } | null;
      const models = body?.data?.map((m) => m.id).filter((x): x is string => typeof x === 'string');
      return models ? { ok: true, models } : { ok: true };
    }
  } catch (err) {
    if (err instanceof AiError && err.kind === 'auth') throw err;
    // Some custom endpoints don't expose /models — fall through to a chat probe.
  }
  // Probe with the smallest possible chat completion.
  const popularModel = provider === 'deepseek' ? 'deepseek-chat' : 'openai/gpt-4o-mini';
  await completeChat(config, key, { model: popularModel, messages: [{ role: 'user', content: 'ping' }], maxTokens: 1 });
  return { ok: true };
}

// --- Port dispatch -----------------------------------------------------------

function send(port: chrome.runtime.Port, msg: WorkerMessage): void {
  try {
    port.postMessage(msg);
  } catch {
    // Port closed mid-flight (UI navigated away) — safe to ignore.
  }
}

async function relayStream(
  port: chrome.runtime.Port,
  id: string,
  model: string,
  gen: AsyncGenerator<StreamEvent, void, unknown>,
): Promise<void> {
  let usage: Usage | null = null;
  for await (const ev of gen) {
    if (ev.type === 'delta') send(port, { id, kind: 'chunk', text: ev.text });
    else if (ev.type === 'usage') {
      usage = ev.usage;
      send(port, { id, kind: 'usage', usage: ev.usage });
    } else if (ev.type === 'done') {
      usage = ev.usage ?? usage;
      send(port, { id, kind: 'done', text: ev.text, usage });
    }
  }
  await recordUsage(model, usage);
}

async function handleOneShot(req: OneShotRequest, signal: AbortSignal): Promise<unknown> {
  switch (req.type) {
    case 'cancel':
      return { cancelled: true };
    case 'validateKey':
      return validateKey(req.key, req.provider, req.baseUrl);
    case 'getAutofillResume': {
      const master = await resumeRepo.getDefault();
      return master ? pickDocument(master) : null;
    }
    case 'getSpend':
      return configStore.getSpend();
    case 'tailorResume':
      return runMeteredAi('resumeTailoring', (ctx) => tailorResume(ctx, req.scope, signal));
    case 'generateBrief':
      return runMeteredAi('interviewBrief', (ctx) => generateBrief(ctx, req.scope, signal));
    case 'scoreAnswer':
      return runMeteredAi('mockFeedback', (ctx) => scoreAnswer(ctx, req.scope, signal));
    case 'checkCompatibility':
      return runMeteredAi('compatibility', (ctx) => checkCompatibility(ctx, req.scope, signal));
    case 'parseJD':
      return runAi((ctx) => parseJobDescription(ctx, req.scope, signal));
    case 'extractProfile':
      return runAi((ctx) => extractProfile(ctx, req.scope, signal));
    case 'mapFields':
      return runAi((ctx) => mapFields(ctx, req.scope, signal));
    default: {
      const _exhaustive: never = req;
      return _exhaustive;
    }
  }
}

async function handleStream(port: chrome.runtime.Port, id: string, req: StreamingRequest, signal: AbortSignal): Promise<void> {
  const ctx = await buildContext();
  switch (req.type) {
    case 'coverLetter':
      return relayStream(port, id, modelForTask(ctx.config, 'coverLetter'), streamCoverLetter(ctx, req.scope, signal));
    case 'mockTurn':
      return relayStream(port, id, modelForTask(ctx.config, 'mockInterview'), streamMockTurn(ctx, req.scope, req.transcript, signal));
    default: {
      const _exhaustive: never = req;
      return _exhaustive;
    }
  }
}

async function dispatch(port: chrome.runtime.Port, env: Envelope, controllers: Map<string, AbortController>): Promise<void> {
  const { id } = env;
  const ctrl = new AbortController();
  controllers.set(id, ctrl);
  const signal = ctrl.signal;

  const oneShot = async (result: unknown) => send(port, { id, kind: 'result', result });

  try {
    if (env.type === 'cancel') return;
    if (isStreaming(env)) return await handleStream(port, id, env, signal);
    return void (await oneShot(await handleOneShot(env, signal)));
  } catch (err) {
    const aiErr = err instanceof AiError ? err : new AiError({ kind: 'unknown', message: String(err), retryable: false });
    send(port, { id, kind: 'error', error: aiErr.toShape() });
  } finally {
    controllers.delete(id);
  }
}

function onConnect(port: chrome.runtime.Port): void {
  if (port.name !== PORT_NAME) return;
  const controllers = new Map<string, AbortController>();
  port.onMessage.addListener((raw: Envelope) => {
    if (raw && (raw as { type?: string }).type === 'cancel') {
      controllers.get(raw.id)?.abort();
      controllers.delete(raw.id);
      return;
    }
    void dispatch(port, raw, controllers);
  });
  port.onDisconnect.addListener(() => {
    for (const c of controllers.values()) c.abort();
    controllers.clear();
  });
}

let started = false;

/** Entry point invoked from the WXT background entrypoint. */
export function startBackground(): void {
  if (started) return;
  started = true;

  chrome.runtime.onConnect.addListener(onConnect);

  // Submit auto-detect from content scripts → stash a pending capture + badge it.
  // We propose, never silently log (PRD §8.1 HITL).
  chrome.runtime.onMessage?.addListener((msg: RuntimeRequest, sender, sendResponse) => {
    if (msg?.type !== 'copilot:submitDetected' && !msg?.type?.startsWith('copilot:pill:')) return false;
    if (msg.type !== 'copilot:submitDetected') {
      handlePillRequest(msg, sender)
        .then(sendResponse)
        .catch((e: unknown) => sendResponse({ ok: false, error: e instanceof Error ? e.message : String(e) }));
      return true;
    }
    const pending: PendingCapture = { posting: msg.posting, detectedAt: new Date().toISOString() };
    void chrome.storage.local.set({ [PENDING_CAPTURE_KEY]: pending }).then(() => {
      chrome.action?.setBadgeText?.({ text: '1' });
      chrome.action?.setBadgeBackgroundColor?.({ color: '#8b5cf6' });
      sendResponse({ ok: true });
    });
    return true;
  });

  // Toolbar click opens the side panel (heavier surfaces live there).
  if (chrome.sidePanel?.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {
      /* not all builds support this; the popup still works */
    });
  }

  // First-run: open the options page for onboarding.
  chrome.runtime.onInstalled.addListener((details) => {
    if (details.reason === 'install') {
      chrome.runtime.openOptionsPage?.().catch(() => {});
    }
    void scheduleAllReminders();
  });

  // Reminder alarms → notifications.
  chrome.alarms?.onAlarm.addListener((alarm) => {
    if (alarm.name.startsWith(REMINDER_ALARM_PREFIX)) void handleAlarm(alarm.name);
  });

  // Keep reminders fresh when the worker spins up.
  void scheduleAllReminders();
}

// Re-export for the messaging client typing convenience.
export type { ClientRequest };

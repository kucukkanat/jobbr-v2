/**
 * Config store — non-secret app config kept in chrome.storage.local so the
 * worker can read it without opening IndexedDB. Provider config, prompt
 * templates, UI settings, onboarding state, and the running spend ledger.
 *
 * Domain entities (applications, profile, stories, …) live in Dexie — see db.ts.
 */

import { DEFAULT_PROVIDER_CONFIG, type ProviderConfig } from '@/lib/ai/providers';
import { DEFAULT_TEMPLATES, type PromptTemplate } from '@/lib/ai/prompts';
import { AI_TASKS, type AiTask } from '@/lib/ai/tasks';
import { emptyLedger, type SpendLedger } from '@/lib/ai/cost';
import type { ID } from '@/lib/domain/types';

export type JobParseMode = 'programmatic' | 'ai';

export type ThemePreference = 'dark' | 'light' | 'system';
export type LastView = 'resumes' | 'tracker' | 'settings';

const THEMES: readonly ThemePreference[] = ['dark', 'light', 'system'];
const LAST_VIEWS: readonly LastView[] = ['resumes', 'tracker', 'settings'];

export interface UiSettings {
  theme: ThemePreference;
  trackerView: 'board' | 'list';
  voiceEnabled: boolean;
  costWarnings: boolean;
  floatingPillEnabled: boolean;
  floatingPillPosition: { x: number; y: number };
  /** Default strategy for the "Add job" button (overridable on the fly). */
  jobParseMode: JobParseMode;
  /** Side panel view to restore on reopen; undefined = default landing. */
  lastView?: LastView;
  /** Résumé used by picker-less surfaces (on-page autofill, pill fit-check).
   *  Undefined = fall back to the most-recently-edited résumé. */
  defaultResumeId?: ID;
}

export interface OnboardingState {
  completed: boolean;
  keyValidated: boolean;
  resumeBootstrapped: boolean;
}

export const DEFAULT_UI_SETTINGS: UiSettings = {
  theme: 'dark',
  trackerView: 'board',
  voiceEnabled: false,
  costWarnings: true,
  floatingPillEnabled: true,
  floatingPillPosition: { x: 24, y: 96 },
  jobParseMode: 'programmatic',
};

export const DEFAULT_ONBOARDING: OnboardingState = {
  completed: false,
  keyValidated: false,
  resumeBootstrapped: false,
};

type StoreShape = {
  'cfg.provider': ProviderConfig;
  'cfg.templates': Record<AiTask, PromptTemplate>;
  'cfg.ui': UiSettings;
  'cfg.onboarding': OnboardingState;
  'cfg.spend': SpendLedger;
};

const DEFAULTS: StoreShape = {
  'cfg.provider': DEFAULT_PROVIDER_CONFIG,
  'cfg.templates': DEFAULT_TEMPLATES,
  'cfg.ui': DEFAULT_UI_SETTINGS,
  'cfg.onboarding': DEFAULT_ONBOARDING,
  'cfg.spend': emptyLedger(),
};

async function get<K extends keyof StoreShape>(key: K): Promise<StoreShape[K]> {
  const res = await chrome.storage.local.get(key);
  const v = res[key];
  return (v ?? DEFAULTS[key]) as StoreShape[K];
}

async function set<K extends keyof StoreShape>(key: K, value: StoreShape[K]): Promise<void> {
  await chrome.storage.local.set({ [key]: value });
}

export const configStore = {
  getProvider: () => get('cfg.provider'),
  setProvider: (v: ProviderConfig) => set('cfg.provider', v),

  /** Templates merged with defaults so newly-added tasks always resolve. */
  async getTemplates(): Promise<Record<AiTask, PromptTemplate>> {
    const stored = await get('cfg.templates');
    const merged = { ...DEFAULT_TEMPLATES } as Record<AiTask, PromptTemplate>;
    for (const t of AI_TASKS) if (stored[t]) merged[t] = stored[t];
    return merged;
  },
  setTemplates: (v: Record<AiTask, PromptTemplate>) => set('cfg.templates', v),

  async getUi(): Promise<UiSettings> {
    const stored = await get('cfg.ui');
    const merged = {
      ...DEFAULT_UI_SETTINGS,
      ...stored,
      floatingPillPosition: { ...DEFAULT_UI_SETTINGS.floatingPillPosition, ...stored.floatingPillPosition },
    };
    // Legacy/corrupt stored values must not leak past the type: fall back to defaults.
    if (!THEMES.includes(merged.theme)) merged.theme = DEFAULT_UI_SETTINGS.theme;
    if (merged.lastView !== undefined && !LAST_VIEWS.includes(merged.lastView)) delete merged.lastView;
    if (merged.defaultResumeId !== undefined && typeof merged.defaultResumeId !== 'number') delete merged.defaultResumeId;
    return merged;
  },
  setUi: (v: UiSettings) => set('cfg.ui', v),

  getOnboarding: () => get('cfg.onboarding'),
  setOnboarding: (v: OnboardingState) => set('cfg.onboarding', v),

  getSpend: () => get('cfg.spend'),
  setSpend: (v: SpendLedger) => set('cfg.spend', v),

  /** React to external changes (e.g. options page edits) live in other surfaces. */
  onChange(cb: (key: keyof StoreShape) => void): () => void {
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== 'local') return;
      for (const k of Object.keys(changes)) {
        if (k in DEFAULTS) cb(k as keyof StoreShape);
      }
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  },
};

/**
 * Provider presets (PRD §7). One OpenAI-compatible client; presets configure
 * base URL + headers. OpenRouter and DeepSeek are first-class; any other
 * compatible endpoint works via a custom base URL.
 */

export type ProviderId = 'openrouter' | 'deepseek' | 'custom';

export interface ProviderPreset {
  id: ProviderId;
  label: string;
  baseUrl: string;
  /** Host pattern requested as an optional permission when selected. */
  hostPattern: string;
  docsUrl: string;
  /** Default model suggestions surfaced in the UI. */
  popularModels: string[];
  /** Extra headers (besides Authorization) the provider likes. */
  extraHeaders?: Record<string, string>;
}

export const PROVIDER_PRESETS: Record<Exclude<ProviderId, 'custom'>, ProviderPreset> = {
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    hostPattern: 'https://openrouter.ai/*',
    docsUrl: 'https://openrouter.ai/keys',
    popularModels: [
      'openai/gpt-4o-mini',
      'openai/gpt-4o',
      'anthropic/claude-3.5-sonnet',
      'anthropic/claude-3.5-haiku',
      'google/gemini-flash-1.5',
      'meta-llama/llama-3.1-70b-instruct',
    ],
    extraHeaders: {
      // OpenRouter uses these for attribution; harmless and recommended.
      'HTTP-Referer': 'https://job-seeker-copilot.local',
      'X-Title': 'Job-Seeker Copilot',
    },
  },
  deepseek: {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    hostPattern: 'https://api.deepseek.com/*',
    docsUrl: 'https://platform.deepseek.com/api_keys',
    popularModels: ['deepseek-chat', 'deepseek-reasoner'],
  },
};

export interface ProviderConfig {
  provider: ProviderId;
  baseUrl: string;
  /** Per-task model overrides; absent => task default. */
  modelOverrides: Partial<Record<string, string>>;
}

export const DEFAULT_PROVIDER_CONFIG: ProviderConfig = {
  provider: 'openrouter',
  baseUrl: PROVIDER_PRESETS.openrouter.baseUrl,
  modelOverrides: {},
};

export function presetFor(provider: ProviderId): ProviderPreset | null {
  if (provider === 'custom') return null;
  return PROVIDER_PRESETS[provider];
}

export function headersFor(config: ProviderConfig, apiKey: string): Record<string, string> {
  const preset = presetFor(config.provider);
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
    ...(preset?.extraHeaders ?? {}),
  };
}

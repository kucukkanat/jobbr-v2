import { DEFAULT_TEMPLATES } from '@/lib/ai/prompts';
import { AI_TASKS } from '@/lib/ai/tasks';
import type { AiContext } from '@/lib/ai/service';
import type { ProviderConfig } from '@/lib/ai/providers';

export const E2E_KEY = process.env.OPENROUTER_API_KEY ?? '';
export const hasKey = E2E_KEY.length > 0;

/** A cheap, fast model used for every task to keep e2e runs quick & affordable. */
export const E2E_MODEL = 'openai/gpt-4o-mini';

export function e2eContext(): AiContext {
  const modelOverrides = Object.fromEntries(AI_TASKS.map((t) => [t, E2E_MODEL]));
  const config: ProviderConfig = {
    provider: 'openrouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    modelOverrides,
  };
  return { config, apiKey: E2E_KEY, templates: DEFAULT_TEMPLATES };
}

export const SAMPLE_JD = `Senior Backend Engineer — Acme Cloud
We're hiring a Senior Backend Engineer to scale our distributed payments platform.
You will design high-throughput services in TypeScript and Go, own reliability (SLOs,
on-call), and mentor engineers. Requirements: 5+ years backend, strong distributed
systems, Postgres, Kubernetes, and a track record of cutting latency and cost.`;

export const SAMPLE_MASTER = {
  summary: 'Backend engineer with 6 years building APIs.',
  experiences: [
    {
      id: 'w1',
      title: 'Backend Engineer',
      company: 'Globex',
      bullets: ['Built REST APIs in Node.js', 'Reduced p99 latency by 40% via caching', 'Mentored two junior engineers'],
    },
  ],
};

export const SAMPLE_PROFILE = {
  contact: { fullName: 'Ada Lovelace', email: 'ada@example.com', phone: '555', location: 'Berlin', headline: 'Backend Engineer' },
  summary: 'Backend engineer with 6 years building APIs.',
  work: SAMPLE_MASTER.experiences,
  skills: ['TypeScript', 'Go', 'Postgres', 'Kubernetes'],
};

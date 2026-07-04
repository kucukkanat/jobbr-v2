/**
 * AI task catalogue (PRD §7 model routing).
 *
 * Each AI-assisted feature is a "task". A task has a stable id, a default
 * model, and whether it expects structured JSON output. The user can override
 * the model per task in the options page; routing reads these defaults.
 */

export const AI_TASKS = [
  'fieldMapping',
  'resumeTailoring',
  'coverLetter',
  'interviewBrief',
  'mockInterview',
  'mockFeedback',
  'jdParsing',
  'profileExtract',
  'compatibility',
] as const;

export type AiTask = (typeof AI_TASKS)[number];

export interface TaskMeta {
  id: AiTask;
  label: string;
  description: string;
  /** Whether the system scaffold forces JSON output. */
  structured: boolean;
  /** Sensible default: cheap models for grunt work, stronger for writing. */
  defaultModel: string;
}

export const TASK_META: Record<AiTask, TaskMeta> = {
  fieldMapping: {
    id: 'fieldMapping',
    label: 'Form field mapping',
    description: 'Maps ambiguous form fields to profile data. Grunt work — keep it cheap.',
    structured: true,
    defaultModel: 'openai/gpt-4o-mini',
  },
  jdParsing: {
    id: 'jdParsing',
    label: 'Job description parsing',
    description: 'Extracts company, role, and requirements from a JD.',
    structured: true,
    defaultModel: 'openai/gpt-4o-mini',
  },
  profileExtract: {
    id: 'profileExtract',
    label: 'Résumé extraction',
    description: 'Parses an uploaded résumé into structured profile fields.',
    structured: true,
    defaultModel: 'openai/gpt-4o-mini',
  },
  resumeTailoring: {
    id: 'resumeTailoring',
    label: 'Résumé tailoring',
    description: 'Proposes per-bullet diffs against your master résumé.',
    structured: true,
    defaultModel: 'anthropic/claude-3.5-sonnet',
  },
  coverLetter: {
    id: 'coverLetter',
    label: 'Cover letter',
    description: 'Drafts a tailored cover letter in your voice.',
    structured: false,
    defaultModel: 'anthropic/claude-3.5-sonnet',
  },
  interviewBrief: {
    id: 'interviewBrief',
    label: 'Interview brief',
    description: 'Generates a tailored prep brief.',
    structured: true,
    defaultModel: 'anthropic/claude-3.5-sonnet',
  },
  mockInterview: {
    id: 'mockInterview',
    label: 'Mock interviewer',
    description: 'Plays an interviewer, one question at a time.',
    structured: false,
    defaultModel: 'anthropic/claude-3.5-sonnet',
  },
  mockFeedback: {
    id: 'mockFeedback',
    label: 'Answer feedback',
    description: 'Scores a mock-interview answer (STAR, specificity, relevance).',
    structured: true,
    defaultModel: 'openai/gpt-4o-mini',
  },
  compatibility: {
    id: 'compatibility',
    label: 'Compatibility scoring',
    description: 'Scores your profile against a job using combined HR fit frameworks. Reasoning matters — use a stronger model.',
    structured: true,
    defaultModel: 'anthropic/claude-3.5-sonnet',
  },
};

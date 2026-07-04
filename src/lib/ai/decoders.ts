import { AiError } from './errors';
import type { BriefQuestion, CompatibilityDimension, CompatibilityGap, ResumeDiff } from '@/lib/domain/types';

type JsonRecord = Record<string, unknown>;

export interface DecodedTailoring {
  diffs: ResumeDiff[];
  emphasizedKeywords: string[];
}

export interface DecodedBrief {
  questions: BriefQuestion[];
  talkingPoints: string[];
  questionsToAsk: string[];
  gaps: string[];
}

export interface DecodedFeedback {
  starAdherence: number;
  specificity: number;
  relevance: number;
  notes: string;
}

export interface DecodedCompatibility {
  overallScore: number;
  dimensions: CompatibilityDimension[];
  matchedStrengths: string[];
  gaps: CompatibilityGap[];
  recommendations: string[];
  assumptions: string[];
}

export function jsonRecord(value: unknown): JsonRecord {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as JsonRecord;
  throw new AiError({ kind: 'parse', message: 'Structured response was not a JSON object', retryable: true });
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : [];
}

function score(value: unknown, round = false): number {
  const n = Number(value) || 0;
  const bounded = Math.max(0, Math.min(100, n));
  return round ? Math.round(bounded) : bounded;
}

export function decodeTailoring(value: unknown): DecodedTailoring {
  const parsed = jsonRecord(value);
  return {
    diffs: Array.isArray(parsed['diffs']) ? parsed['diffs'].map(normalizeDiff) : [],
    emphasizedKeywords: strings(parsed['emphasizedKeywords']),
  };
}

function normalizeDiff(raw: unknown, i: number): ResumeDiff {
  const d = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as JsonRecord) : {};
  const op = d['op'] === 'add' || d['op'] === 'remove' || d['op'] === 'replace' ? d['op'] : 'replace';
  const target = d['target'] === 'summary' ? 'summary' : 'bullet';
  return {
    id: typeof d['id'] === 'string' ? d['id'] : `d${i}`,
    op,
    target,
    experienceId: typeof d['experienceId'] === 'string' ? d['experienceId'] : undefined,
    before: typeof d['before'] === 'string' ? d['before'] : undefined,
    after: typeof d['after'] === 'string' ? d['after'] : undefined,
    rationale: typeof d['rationale'] === 'string' ? d['rationale'] : '',
    status: 'proposed',
  };
}

export function decodeBrief(value: unknown): DecodedBrief {
  const parsed = jsonRecord(value);
  const questions: BriefQuestion[] = Array.isArray(parsed['questions'])
    ? parsed['questions'].map((q) => {
        const o = q && typeof q === 'object' && !Array.isArray(q) ? (q as JsonRecord) : {};
        const category = o['category'] === 'role' || o['category'] === 'technical' ? o['category'] : 'behavioral';
        return { category, question: String(o['question'] ?? ''), talkingPoints: strings(o['talkingPoints']) };
      })
    : [];
  return {
    questions,
    talkingPoints: strings(parsed['talkingPoints']),
    questionsToAsk: strings(parsed['questionsToAsk']),
    gaps: strings(parsed['gaps']),
  };
}

export function decodeFeedback(value: unknown): DecodedFeedback {
  const parsed = jsonRecord(value);
  return {
    starAdherence: score(parsed['starAdherence']),
    specificity: score(parsed['specificity']),
    relevance: score(parsed['relevance']),
    notes: String(parsed['notes'] ?? ''),
  };
}

export function decodeCompatibility(value: unknown): DecodedCompatibility {
  const parsed = jsonRecord(value);
  const dimensions: CompatibilityDimension[] = Array.isArray(parsed['dimensions'])
    ? parsed['dimensions'].map((d) => {
        const o = d && typeof d === 'object' && !Array.isArray(d) ? (d as JsonRecord) : {};
        return {
          name: String(o['name'] ?? ''),
          weight: Number(o['weight']) || 0,
          score: score(o['score'], true),
          rationale: String(o['rationale'] ?? ''),
        };
      })
    : [];
  const gaps: CompatibilityGap[] = Array.isArray(parsed['gaps'])
    ? parsed['gaps'].map((g) => {
        const o = g && typeof g === 'object' && !Array.isArray(g) ? (g as JsonRecord) : {};
        return {
          requirement: String(o['requirement'] ?? ''),
          type: o['type'] === 'must-have' ? 'must-have' : 'nice-to-have',
          note: String(o['note'] ?? ''),
        };
      })
    : [];
  let overall = score(parsed['overall_score'], true);
  if (!overall && dimensions.length) {
    const weightSum = dimensions.reduce((sum, d) => sum + d.weight, 0) || 100;
    overall = score(dimensions.reduce((sum, d) => sum + d.score * d.weight, 0) / weightSum, true);
  }
  return {
    overallScore: overall,
    dimensions,
    matchedStrengths: strings(parsed['matched_strengths']),
    gaps,
    recommendations: strings(parsed['recommendations']),
    assumptions: strings(parsed['assumptions']),
  };
}

export function decodeStringMap(value: unknown, property: string): Record<string, string> {
  const parsed = jsonRecord(value);
  const raw = parsed[property];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [key, val] of Object.entries(raw)) if (typeof val === 'string') out[key] = val;
  return out;
}

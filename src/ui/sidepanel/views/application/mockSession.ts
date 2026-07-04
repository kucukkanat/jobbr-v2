/**
 * Pure mock-interview session logic, extracted from MockTab so persistence and
 * scoring behavior can be unit-tested without a DOM.
 */

import { db } from '@/lib/storage/db';
import type { AnswerFeedback, ID, MockSession, MockTurn } from '@/lib/domain/types';

/** Turns worth persisting/replaying — drops the in-flight streaming placeholder. */
export const cleanTurns = (turns: MockTurn[]): MockTurn[] => turns.filter((t) => t.text.trim().length > 0);

/**
 * Newest stored session for an application. mockRepo.list() orders by a
 * createdAt index the mockSessions table never declared (Dexie SchemaError at
 * runtime), so query the indexed applicationId directly until the repo grows a
 * forApplication() helper.
 */
export const sessionForApplication = (applicationId: ID): Promise<MockSession | undefined> =>
  db().mockSessions.where('applicationId').equals(applicationId).last();

const verdict = (overall: number): string =>
  overall >= 80
    ? 'Strong showing — structured, specific, on-point answers.'
    : overall >= 60
      ? 'Solid run — tighten the structure and add concrete outcomes.'
      : overall >= 40
        ? 'Mixed results — lean harder on STAR and quantify what you did.'
        : 'Rough run — rehearse your stories with specific, measurable results.';

/** Per-metric averages across scored answers plus a one-line verdict; null when nothing was scored. */
export function sessionScorecard(turns: MockTurn[]): AnswerFeedback | null {
  const scored = turns.flatMap((t) => (t.role === 'candidate' && t.feedback ? [t.feedback] : []));
  if (scored.length === 0) return null;
  const avg = (pick: (f: AnswerFeedback) => number): number => Math.round(scored.reduce((sum, f) => sum + pick(f), 0) / scored.length);
  const starAdherence = avg((f) => f.starAdherence);
  const specificity = avg((f) => f.specificity);
  const relevance = avg((f) => f.relevance);
  return { starAdherence, specificity, relevance, notes: verdict(Math.round((starAdherence + specificity + relevance) / 3)) };
}

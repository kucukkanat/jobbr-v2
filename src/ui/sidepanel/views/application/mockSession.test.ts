import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { CopilotDB, __setDb } from '@/lib/storage/db';
import { mockRepo } from '@/lib/storage/repos';
import { defaultMockConfig } from '@/lib/domain/factories';
import { cleanTurns, sessionForApplication, sessionScorecard } from './mockSession';
import type { AnswerFeedback, MockSession, MockTurn } from '@/lib/domain/types';

const fb = (starAdherence: number, specificity: number, relevance: number): AnswerFeedback => ({
  starAdherence,
  specificity,
  relevance,
  notes: 'n',
});
const interviewer = (text: string): MockTurn => ({ role: 'interviewer', text });
const candidate = (text: string, feedback?: AnswerFeedback): MockTurn => ({ role: 'candidate', text, feedback });
const session = (partial: Partial<MockSession> = {}): Omit<MockSession, 'id'> => ({
  applicationId: 1,
  config: defaultMockConfig(),
  turns: [],
  scorecard: null,
  createdAt: new Date().toISOString(),
  ...partial,
});

describe('cleanTurns', () => {
  it('drops the empty streaming placeholder but keeps order', () => {
    const turns = [interviewer('Q1'), candidate('A1'), interviewer('  '), interviewer('')];
    expect(cleanTurns(turns)).toEqual([interviewer('Q1'), candidate('A1')]);
  });
});

describe('sessionScorecard', () => {
  it('returns null when no candidate answer was scored', () => {
    expect(sessionScorecard([])).toBeNull();
    expect(sessionScorecard([interviewer('Q'), candidate('unscored')])).toBeNull();
  });

  it('averages each metric across scored answers, rounding to integers', () => {
    const turns = [
      interviewer('Q1'),
      candidate('A1', fb(80, 70, 61)),
      interviewer('Q2'),
      candidate('A2', fb(71, 60, 50)),
      candidate('unscored answer'),
    ];
    const sc = sessionScorecard(turns);
    expect(sc).toMatchObject({ starAdherence: 76, specificity: 65, relevance: 56 });
  });

  it('picks the verdict tier from the overall average', () => {
    const note = (n: number) => sessionScorecard([candidate('a', fb(n, n, n))])?.notes;
    expect(note(90)).toMatch(/^Strong/);
    expect(note(80)).toMatch(/^Strong/);
    expect(note(65)).toMatch(/^Solid/);
    expect(note(45)).toMatch(/^Mixed/);
    expect(note(10)).toMatch(/^Rough/);
  });
});

describe('mockRepo session round-trip', () => {
  let counter = 0;
  beforeEach(() => {
    __setDb(new CopilotDB(`mock-session-db-${counter++}`));
  });
  afterEach(() => {
    __setDb(null);
  });

  it('persists transcript, per-answer feedback, and scorecard', async () => {
    const turns = [interviewer('Tell me about a launch.'), candidate('I shipped X.', fb(90, 85, 80))];
    const id = await mockRepo.create(session({ turns, scorecard: sessionScorecard(turns) }));
    const got = await mockRepo.get(id as number);
    expect(got?.turns).toEqual(turns);
    expect(got?.turns[1]?.feedback?.starAdherence).toBe(90);
    expect(got?.scorecard?.notes).toMatch(/^Strong/);
  });

  it('updates the same row (upsert semantics) and finds it by application', async () => {
    const id = await mockRepo.create(session({ turns: [interviewer('Q1')] }));
    await mockRepo.update(id as number, { turns: [interviewer('Q1'), candidate('A1')], scorecard: fb(50, 50, 50) });

    const found = await sessionForApplication(1);
    expect(found?.id).toBe(id);
    expect(found?.turns).toHaveLength(2);
    expect(found?.scorecard?.relevance).toBe(50);
  });

  it('sessionForApplication scopes to the application and prefers the newest row', async () => {
    await mockRepo.create(session({ applicationId: 2 }));
    const older = await mockRepo.create(session({ applicationId: 7 }));
    const newer = await mockRepo.create(session({ applicationId: 7 }));
    expect((await sessionForApplication(7))?.id).toBe(newer);
    expect((await sessionForApplication(7))?.id).not.toBe(older);
    expect(await sessionForApplication(999)).toBeUndefined();
  });
});

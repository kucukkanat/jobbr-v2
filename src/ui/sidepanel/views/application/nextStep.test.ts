import { describe, it, expect } from 'vitest';
import { suggestNextStep } from './nextStep';

describe('suggestNextStep', () => {
  it('asks for the JD before anything else', () => {
    expect(suggestNextStep({ stage: 'interview', hasJd: false, hasReport: true })?.key).toBe('add-jd');
  });

  it('asks for a fit check once the JD exists', () => {
    expect(suggestNextStep({ stage: 'saved', hasJd: true, hasReport: false })?.key).toBe('check-fit');
  });

  it('walks the stage ladder once JD and report exist', () => {
    const base = { hasJd: true, hasReport: true } as const;
    expect(suggestNextStep({ ...base, stage: 'saved' })?.key).toBe('tailor');
    expect(suggestNextStep({ ...base, stage: 'applied' })?.key).toBe('set-reminder');
    expect(suggestNextStep({ ...base, stage: 'screening' })?.key).toBe('brief');
    expect(suggestNextStep({ ...base, stage: 'interview' })?.key).toBe('brief');
    expect(suggestNextStep({ ...base, stage: 'offer' })?.key).toBe('mock');
  });

  it('goes quiet for closed applications', () => {
    expect(suggestNextStep({ stage: 'closed', hasJd: true, hasReport: true })).toBeNull();
  });

  it('routes tab-bound steps to their workbench', () => {
    expect(suggestNextStep({ stage: 'saved', hasJd: true, hasReport: false })?.tab).toBe('fit');
    expect(suggestNextStep({ stage: 'offer', hasJd: true, hasReport: true })?.tab).toBe('mock');
  });
});

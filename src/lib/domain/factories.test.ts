import { describe, it, expect } from 'vitest';
import { documentIsEmpty, emptyResumeDocument, blankWork } from './factories';

describe('documentIsEmpty', () => {
  it('treats a blank document as empty', () => {
    expect(documentIsEmpty(emptyResumeDocument())).toBe(true);
  });

  it('ignores whitespace-only names', () => {
    expect(documentIsEmpty({ ...emptyResumeDocument(), contact: { ...emptyResumeDocument().contact, fullName: '   ' } })).toBe(true);
  });

  it('is non-empty once a name is present', () => {
    expect(documentIsEmpty({ ...emptyResumeDocument(), contact: { ...emptyResumeDocument().contact, fullName: 'Ada Lovelace' } })).toBe(
      false,
    );
  });

  it('is non-empty once a role is present, even without a name', () => {
    expect(documentIsEmpty({ ...emptyResumeDocument(), work: [blankWork()] })).toBe(false);
  });

  it('is non-empty once a skill is present, even without a name or role', () => {
    expect(documentIsEmpty({ ...emptyResumeDocument(), skills: ['TypeScript'] })).toBe(false);
  });
});

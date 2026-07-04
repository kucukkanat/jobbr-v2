import { describe, it, expect } from 'vitest';
import { matchField, mapForm, stripSkeleton, type FieldDescriptor } from './heuristics';

function fd(partial: Partial<FieldDescriptor>): FieldDescriptor {
  return {
    ref: 'f0',
    tag: 'input',
    type: 'text',
    name: '',
    id: '',
    autocomplete: '',
    placeholder: '',
    ariaLabel: '',
    label: '',
    required: false,
    ...partial,
  };
}

describe('matchField', () => {
  it('uses autocomplete as a high-confidence signal', () => {
    expect(matchField(fd({ autocomplete: 'email' }))).toEqual({ key: 'email', confidence: 'high' });
    expect(matchField(fd({ autocomplete: 'given-name' }))).toEqual({ key: 'firstName', confidence: 'high' });
  });

  it('uses input type email/tel as high confidence', () => {
    expect(matchField(fd({ type: 'email' }))?.key).toBe('email');
    expect(matchField(fd({ type: 'tel' }))?.key).toBe('phone');
  });

  it('matches first/last name before generic name', () => {
    expect(matchField(fd({ label: 'First Name' }))?.key).toBe('firstName');
    expect(matchField(fd({ label: 'Last Name' }))?.key).toBe('lastName');
    expect(matchField(fd({ label: 'Full Name' }))?.key).toBe('fullName');
  });

  it('matches links by keyword', () => {
    expect(matchField(fd({ label: 'LinkedIn URL' }))?.key).toBe('linkedin');
    expect(matchField(fd({ placeholder: 'github.com/you' }))?.key).toBe('github');
  });

  it('returns null for unknown fields', () => {
    expect(matchField(fd({ label: 'Favorite color' }))).toBeNull();
  });
});

describe('mapForm', () => {
  it('separates confident matches from ambiguous fields', () => {
    const fields = [
      fd({ ref: 'f0', autocomplete: 'email' }),
      fd({ ref: 'f1', label: 'Phone' }),
      fd({ ref: 'f2', label: 'Favorite color' }),
    ];
    const { mapped, ambiguous } = mapForm(fields);
    expect(mapped.map((m) => m.key).sort()).toEqual(['email', 'phone']);
    expect(ambiguous.map((a) => a.ref)).toEqual(['f2']);
  });

  it('does not map two fields to the same key', () => {
    const fields = [fd({ ref: 'f0', label: 'Name' }), fd({ ref: 'f1', label: 'Your name' })];
    const { mapped, ambiguous } = mapForm(fields);
    expect(mapped).toHaveLength(1);
    expect(ambiguous).toHaveLength(1); // the second "name" becomes ambiguous
  });
});

describe('stripSkeleton', () => {
  it('omits id/autocomplete/aria (keeps only structural + label hints)', () => {
    const out = stripSkeleton([fd({ id: 'secret', autocomplete: 'email', label: 'Email', ariaLabel: 'x' })]);
    expect(out[0]).not.toHaveProperty('id');
    expect(out[0]).not.toHaveProperty('autocomplete');
    expect(out[0]).toHaveProperty('label', 'Email');
  });
});

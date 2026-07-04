import { describe, it, expect } from 'vitest';
import { renderTemplate, resolvePath, templateVars, assembleMessages, defaultTemplate } from './prompts';

describe('resolvePath', () => {
  const scope = { profile: { contact: { fullName: 'Ada Lovelace' } }, company: 'Acme' };
  it('resolves nested paths', () => {
    expect(resolvePath(scope, 'profile.contact.fullName')).toBe('Ada Lovelace');
    expect(resolvePath(scope, 'company')).toBe('Acme');
  });
  it('returns undefined for missing paths', () => {
    expect(resolvePath(scope, 'profile.nope.deep')).toBeUndefined();
  });
});

describe('renderTemplate', () => {
  it('replaces tokens and leaves none behind', () => {
    const out = renderTemplate('Hi {{company}} — {{profile.contact.fullName}}', {
      company: 'Acme',
      profile: { contact: { fullName: 'Ada' } },
    });
    expect(out).toBe('Hi Acme — Ada');
  });
  it('renders missing vars as empty string (not the token)', () => {
    expect(renderTemplate('A{{missing}}B', {})).toBe('AB');
  });
  it('stringifies objects as pretty JSON', () => {
    const out = renderTemplate('{{x}}', { x: { a: 1 } });
    expect(out).toContain('"a": 1');
  });
  it('tolerates whitespace inside braces', () => {
    expect(renderTemplate('{{  company  }}', { company: 'Z' })).toBe('Z');
  });
});

describe('templateVars', () => {
  it('lists unique referenced paths', () => {
    expect(templateVars('{{a}} {{b.c}} {{a}}').sort()).toEqual(['a', 'b.c']);
  });
});

describe('assembleMessages', () => {
  it('combines scaffold + rendered instruction, and renders the user template', () => {
    const tpl = defaultTemplate('coverLetter');
    const { system, user } = assembleMessages(tpl, {
      company: 'Acme',
      role: 'Engineer',
      jobDescription: 'Build things',
      profile: { contact: { fullName: 'Ada' } },
      voiceSample: '',
    });
    expect(system).toContain('cover-letter writer');
    expect(user).toContain('COMPANY: Acme');
    expect(user).toContain('ROLE: Engineer');
    expect(user).not.toContain('{{');
  });
});

describe('defaultTemplate', () => {
  it('returns a deep clone (mutation-safe)', () => {
    const a = defaultTemplate('resumeTailoring');
    a.instructionBody = 'changed';
    const b = defaultTemplate('resumeTailoring');
    expect(b.instructionBody).not.toBe('changed');
  });
});

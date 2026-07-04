import { describe, it, expect } from 'vitest';
import { extractJson } from './json';
import { AiError } from './errors';

describe('extractJson', () => {
  it('parses plain JSON', () => {
    expect(extractJson('{"a":1}')).toEqual({ a: 1 });
  });
  it('strips ```json fences', () => {
    expect(extractJson('```json\n{"a":2}\n```')).toEqual({ a: 2 });
  });
  it('extracts a balanced object embedded in prose', () => {
    expect(extractJson('Sure! Here is the result: {"a":3, "b":{"c":4}} — hope that helps')).toEqual({
      a: 3,
      b: { c: 4 },
    });
  });
  it('handles braces inside strings', () => {
    expect(extractJson('{"text":"a } b { c"}')).toEqual({ text: 'a } b { c' });
  });
  it('throws a parse AiError on garbage', () => {
    expect(() => extractJson('not json at all')).toThrowError(AiError);
  });
});

import { describe, it, expect } from 'vitest';
import { resolveTheme } from './useTheme';

describe('resolveTheme', () => {
  it('passes explicit preferences through regardless of the OS', () => {
    expect(resolveTheme('dark', true)).toBe('dark');
    expect(resolveTheme('light', false)).toBe('light');
  });

  it('follows the OS for system', () => {
    expect(resolveTheme('system', true)).toBe('light');
    expect(resolveTheme('system', false)).toBe('dark');
  });
});

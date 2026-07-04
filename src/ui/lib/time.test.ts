import { describe, it, expect } from 'vitest';
import { formatRelative } from './time';

const NOW = new Date('2026-07-01T12:00:00Z').getTime();
const ago = (ms: number) => new Date(NOW - ms).toISOString();

describe('formatRelative', () => {
  it('walks the ladder: just now → minutes → hours → days → date', () => {
    expect(formatRelative(ago(10_000), NOW)).toBe('just now');
    expect(formatRelative(ago(5 * 60_000), NOW)).toBe('5m ago');
    expect(formatRelative(ago(3 * 3_600_000), NOW)).toBe('3h ago');
    expect(formatRelative(ago(2 * 86_400_000), NOW)).toBe('2d ago');
  });

  it('falls back to a short date past two weeks', () => {
    expect(formatRelative(ago(20 * 86_400_000), NOW)).toMatch(/Jun/);
  });

  it('returns empty for unparseable input', () => {
    expect(formatRelative('not-a-date', NOW)).toBe('');
  });
});

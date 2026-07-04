/** Shared fit-score presentation — one set of thresholds everywhere a score renders. */

export function scoreColor(score: number): string {
  if (score >= 75) return 'var(--success)';
  if (score >= 50) return 'var(--warning)';
  return 'var(--danger)';
}

export function verdict(score: number): string {
  if (score >= 80) return 'Strong match';
  if (score >= 65) return 'Good match';
  if (score >= 50) return 'Partial match';
  return 'Stretch role';
}

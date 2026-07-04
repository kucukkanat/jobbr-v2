export function slugId(value: string): string {
  const slug = value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'element';
}

export function testId(prefix: string, value: string): string {
  return `${prefix}-${slugId(value)}`;
}

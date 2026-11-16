export function translate(i18n: unknown, key: string): string {
  let node: unknown = i18n;
  for (const part of key.split('.')) {
    if (!node || typeof node !== 'object') return key;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === 'string' ? node : key;
}

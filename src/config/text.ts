import type { I18nText, TextTable } from './types';
import { isRecord } from './util';

export const I18N_PREFIX = '$';

export function resolveText(value: I18nText | undefined, lang: string, table?: TextTable): string {
  if (typeof value === 'string' && value.startsWith(I18N_PREFIX) && table) {
    const key = value.slice(I18N_PREFIX.length);
    const entry = table[key];
    return entry === undefined ? key : resolveText(entry, lang);
  }
  if (value === undefined) return '';
  if (typeof value === 'string') return value;
  const direct = value[lang];
  if (typeof direct === 'string' && direct) return direct;
  const base = lang.split('-')[0];
  if (base !== lang && typeof value[base] === 'string' && value[base]) return value[base];
  if (typeof value['default'] === 'string' && value['default']) return value['default'];
  const first = Object.values(value).find((entry) => typeof entry === 'string' && entry);
  return first ?? '';
}

export function parseText(raw: unknown): I18nText | null {
  if (typeof raw === 'string') return raw.trim() ? raw : null;
  if (!isRecord(raw)) return null;
  const entries = Object.entries(raw).filter((entry): entry is [string, string] => typeof entry[1] === 'string');
  if (!entries.length) return null;
  const record = Object.fromEntries(entries);
  if (!record['default']) record['default'] = entries[0][1];
  return record;
}

export function parseTextTable(raw: unknown): TextTable {
  if (!isRecord(raw)) return {};
  const table: TextTable = Object.create(null);
  for (const [key, value] of Object.entries(raw)) {
    const parsed = parseText(value);
    if (parsed) table[key] = parsed;
  }
  return table;
}

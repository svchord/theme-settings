export const ID_PATTERN = /^[A-Za-z0-9_-]+$/;

export const HEX_PATTERN = /^#[0-9a-fA-F]{6}$/;

export const isHexColor = (value: string): boolean => HEX_PATTERN.test(value);

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

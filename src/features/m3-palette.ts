import { Hct, SchemeContent, argbFromHex, hexFromArgb } from '@material/material-color-utilities';
import type { ApplyRule } from '../config/types';
import type { PaletteExtension } from '../apply/types';

const DEFAULT_TONES = [0, 4, 6, 10, 12, 17, 20, 22, 24, 30, 40, 50, 60, 70, 80, 87, 90, 92, 94, 95, 96, 98, 99, 100];

const FAMILIES = ['primary', 'secondary', 'tertiary', 'neutral', 'neutral-variant', 'error'] as const;
const MAX_CACHE = 64;

const cache = new Map<string, string>();

/**
 * 种子色 → `--md-ref-palette-*` 声明串。
 *
 * M3 的 sys-color 是「角色 → 某 palette 的某 tone」的静态映射，
 * 所以只覆盖 palette，48 个颜色角色通过 var() 自动跟随，不需要重算角色值。
 * palette 与明暗无关，一套值同时服务亮暗。
 */
export function m3PaletteCss(seed: string, tones: readonly number[] = DEFAULT_TONES): string {
  const key = seed.toLowerCase() + '|' + tones.join(',');
  const cached = cache.get(key);
  if (cached !== undefined) return cached;

  const scheme = new SchemeContent(Hct.fromInt(argbFromHex(seed)), false, 0);
  const palettes = {
    primary: scheme.primaryPalette,
    secondary: scheme.secondaryPalette,
    tertiary: scheme.tertiaryPalette,
    neutral: scheme.neutralPalette,
    'neutral-variant': scheme.neutralVariantPalette,
    error: scheme.errorPalette,
  } as const;

  const declarations: string[] = [];
  for (const family of FAMILIES) {
    for (const tone of tones) {
      declarations.push(`--md-ref-palette-${family}${tone}: ${hexFromArgb(palettes[family].tone(tone))};`);
    }
  }
  const css = declarations.join(' ');

  if (cache.size >= MAX_CACHE) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, css);
  return css;
}

export const m3PaletteExtension: PaletteExtension = {
  id: 'm3',
  generate(seed: string, rule: ApplyRule): string {
    return m3PaletteCss(seed, rule.tones);
  },
};

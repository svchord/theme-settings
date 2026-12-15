import {
  Hct,
  SchemeContent,
  SchemeFidelity,
  SchemeMonochrome,
  SchemeTonalSpot,
  SchemeExpressive,
  SchemeVibrant,
  SchemeNeutral,
  argbFromHex,
  hexFromArgb,
} from '@material/material-color-utilities';
import type { PaletteExtension } from '../apply/types';

const DEFAULT_TONES = [0, 4, 6, 10, 12, 17, 20, 22, 24, 30, 40, 50, 60, 70, 80, 87, 90, 92, 94, 95, 96, 98, 99, 100];

const FAMILIES = ['primary', 'secondary', 'tertiary', 'neutral', 'neutral-variant', 'error'] as const;
const MAX_CACHE = 64;

const cache = new Map<string, string>();

// 未声明 schemeFrom 的旧主题只消费原始色阶。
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
  return remember(key, declarations.join(' '));
}

function remember(key: string, css: string): string {
  if (cache.size >= MAX_CACHE) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, css);
  return css;
}

const ROLES = [
  'background',
  'error',
  'errorContainer',
  'inverseOnSurface',
  'inversePrimary',
  'inverseSurface',
  'onBackground',
  'onError',
  'onErrorContainer',
  'onPrimary',
  'onPrimaryContainer',
  'onPrimaryFixed',
  'onPrimaryFixedVariant',
  'onSecondary',
  'onSecondaryContainer',
  'onSecondaryFixed',
  'onSecondaryFixedVariant',
  'onSurface',
  'onSurfaceVariant',
  'onTertiary',
  'onTertiaryContainer',
  'onTertiaryFixed',
  'onTertiaryFixedVariant',
  'outline',
  'outlineVariant',
  'primary',
  'primaryContainer',
  'primaryFixed',
  'primaryFixedDim',
  'scrim',
  'secondary',
  'secondaryContainer',
  'secondaryFixed',
  'secondaryFixedDim',
  'shadow',
  'surface',
  'surfaceBright',
  'surfaceContainer',
  'surfaceContainerHigh',
  'surfaceContainerHighest',
  'surfaceContainerLow',
  'surfaceContainerLowest',
  'surfaceDim',
  'surfaceVariant',
  'tertiary',
  'tertiaryContainer',
  'tertiaryFixed',
  'tertiaryFixedDim',
] as const;

const schemes = new Map<string, [typeof SchemeTonalSpot, '2021' | '2025']>([
  ['tonal-spot', [SchemeTonalSpot, '2025']],
  ['expressive', [SchemeExpressive, '2025']],
  ['vibrant', [SchemeVibrant, '2025']],
  ['neutral', [SchemeNeutral, '2025']],
  ['fidelity', [SchemeFidelity, '2021']],
  ['monochrome', [SchemeMonochrome, '2021']],
]);

export function m3RoleCss(seed: string, variant: string, dark: boolean): string {
  const key = `roles|${seed.toLowerCase()}|${variant}|${dark}`;
  const cached = cache.get(key);
  if (cached !== undefined) return cached;

  // 兼容旧配置中自定义种子的 auto 选项。
  const [Scheme, spec] = schemes.get(variant) ?? [SchemeTonalSpot, '2025'];
  const scheme = new Scheme(Hct.fromInt(argbFromHex(seed)), dark, 0, spec, 'phone');
  const css = ROLES.map((role) => {
    const name = role.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase());
    return `--md-sys-color-${name}: ${hexFromArgb(scheme[role])};`;
  });
  return remember(key, css.join(' '));
}

export const m3PaletteExtension: PaletteExtension = {
  id: 'm3',
  generate(seed, rule, scheme, dark = false) {
    return scheme ? m3RoleCss(seed, scheme, dark) : m3PaletteCss(seed, rule.tones);
  },
};

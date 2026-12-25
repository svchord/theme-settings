import {
  Hct,
  TonalPalette,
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

// 兼容旧配置中自定义种子的 auto 选项，未声明变体与未知值同样回落 Tonal Spot。
function createScheme(seed: string, variant: string, dark: boolean) {
  const [Scheme, spec] = schemes.get(variant) ?? [SchemeTonalSpot, '2025'];
  return new Scheme(Hct.fromInt(argbFromHex(seed)), dark, 0, spec, 'phone');
}

/* 取色面板拖动时 m3SchemeRoles（预览）和 m3RoleCss（落样式）在同一帧对同一 hex 连续请求，
 * 缓存 Scheme 实例避免一个种子建两遍。小容量 LRU 也让来回拖回刚走过的色值直接命中。 */
const schemeCache = new Map<string, ReturnType<typeof createScheme>>();
const MAX_SCHEME_CACHE = 32;

function getScheme(seed: string, variant: string | undefined, dark: boolean) {
  const key = `${seed.toLowerCase()}|${variant ?? ''}|${dark}`;
  const cached = schemeCache.get(key);
  if (cached) return cached;
  const scheme = createScheme(seed, variant ?? '', dark);
  if (schemeCache.size >= MAX_SCHEME_CACHE) {
    const oldest = schemeCache.keys().next().value;
    if (oldest !== undefined) schemeCache.delete(oldest);
  }
  schemeCache.set(key, scheme);
  return scheme;
}

export function m3RoleCss(seed: string, variant: string, dark: boolean): string {
  const key = `roles|${seed.toLowerCase()}|${variant}|${dark}`;
  const cached = cache.get(key);
  if (cached !== undefined) return cached;

  const scheme = getScheme(seed, variant, dark);
  const css = ROLES.map((role) => {
    const name = role.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase());
    return `--md-sys-color-${name}: ${hexFromArgb(scheme[role])};`;
  });
  return remember(key, css.join(' '));
}

export interface M3SchemeRoles {
  primary: string;
  onPrimary: string;
  secondary: string;
  onSecondary: string;
  tertiary: string;
  onTertiary: string;
}

const previewCache = new Map<string, M3SchemeRoles>();

const onSeedCache = new Map<string, string>();

function wcagLuminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Hero 种子色横幅上的前景文字色：用种子色调色板的 tone 20 / 98 选 WCAG 对比度更高的一档。 */
export function onSeedTextColor(hex: string): string {
  const key = hex.toLowerCase();
  const cached = onSeedCache.get(key);
  if (cached) return cached;
  const palette = TonalPalette.fromInt(argbFromHex(key));
  const darkText = hexFromArgb(palette.tone(20));
  const lightText = hexFromArgb(palette.tone(98));
  const lBg = wcagLuminance(key);
  const lDark = wcagLuminance(darkText);
  const lLight = wcagLuminance(lightText);
  const rDark = (Math.max(lBg, lDark) + 0.05) / (Math.min(lBg, lDark) + 0.05);
  const rLight = (Math.max(lBg, lLight) + 0.05) / (Math.min(lBg, lLight) + 0.05);
  const fg = rDark >= rLight ? darkText : lightText;
  if (onSeedCache.size >= 128) {
    const oldest = onSeedCache.keys().next().value;
    if (oldest !== undefined) onSeedCache.delete(oldest);
  }
  onSeedCache.set(key, fg);
  return fg;
}

/** 取色面板内的色板预览：与实际注入的 scheme 同源，避免预览色和生效色两套算法。 */
export function m3SchemeRoles(seed: string, variant: string | undefined, dark: boolean): M3SchemeRoles {
  const key = `preview|${seed.toLowerCase()}|${variant ?? ''}|${dark}`;
  const cached = previewCache.get(key);
  if (cached) return cached;
  const scheme = getScheme(seed, variant, dark);
  const roles: M3SchemeRoles = {
    primary: hexFromArgb(scheme.primary),
    onPrimary: hexFromArgb(scheme.onPrimary),
    secondary: hexFromArgb(scheme.secondary),
    onSecondary: hexFromArgb(scheme.onSecondary),
    tertiary: hexFromArgb(scheme.tertiary),
    onTertiary: hexFromArgb(scheme.onTertiary),
  };
  if (previewCache.size >= MAX_CACHE) {
    const oldest = previewCache.keys().next().value;
    if (oldest !== undefined) previewCache.delete(oldest);
  }
  previewCache.set(key, roles);
  return roles;
}

export const m3PaletteExtension: PaletteExtension = {
  id: 'm3',
  generate(seed, rule, scheme, dark = false) {
    return scheme ? m3RoleCss(seed, scheme, dark) : m3PaletteCss(seed, rule.tones);
  },
};

import {
  Hct,
  TonalPalette,
  SchemeContent,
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

// 未声明 schemeFrom 的调色板只消费原始色阶。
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
  return remember(cache, key, declarations.join(' '));
}

function remember<T>(cache: Map<string, T>, key: string, value: T, limit = MAX_CACHE): T {
  if (cache.size >= limit) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
  return value;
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

type ColorRole = (typeof ROLES)[number];

// Figma Material 3 Design Kit `M3` 集合的 Light / Dark 基线值（不含已弃用的 Surface Tint）。
// MCU 0.4.0 的 2021 与 2025 规范都生成不出这组基线紫，按 Figma 数据静态固化。
const BASELINE_COLORS: Record<'light' | 'dark', Record<ColorRole, string>> = {
  light: {
    background: '#fef7ff',
    error: '#b3261e',
    errorContainer: '#f9dedc',
    inverseOnSurface: '#f5eff7',
    inversePrimary: '#d0bcff',
    inverseSurface: '#322f35',
    onBackground: '#1d1b20',
    onError: '#ffffff',
    onErrorContainer: '#852221',
    onPrimary: '#ffffff',
    onPrimaryContainer: '#4f378a',
    onPrimaryFixed: '#21005d',
    onPrimaryFixedVariant: '#4f378b',
    onSecondary: '#ffffff',
    onSecondaryContainer: '#4a4459',
    onSecondaryFixed: '#1d192b',
    onSecondaryFixedVariant: '#4a4458',
    onSurface: '#1d1b20',
    onSurfaceVariant: '#49454f',
    onTertiary: '#ffffff',
    onTertiaryContainer: '#633b48',
    onTertiaryFixed: '#31111d',
    onTertiaryFixedVariant: '#633b48',
    outline: '#79747e',
    outlineVariant: '#cac4d0',
    primary: '#6750a4',
    primaryContainer: '#eaddff',
    primaryFixed: '#eaddff',
    primaryFixedDim: '#d0bcff',
    scrim: '#000000',
    secondary: '#625b71',
    secondaryContainer: '#e8def8',
    secondaryFixed: '#e8def8',
    secondaryFixedDim: '#ccc2dc',
    shadow: '#000000',
    surface: '#fef7ff',
    surfaceBright: '#fef7ff',
    surfaceContainer: '#f3edf7',
    surfaceContainerHigh: '#ece6f0',
    surfaceContainerHighest: '#e6e0e9',
    surfaceContainerLow: '#f7f2fa',
    surfaceContainerLowest: '#ffffff',
    surfaceDim: '#ded8e1',
    surfaceVariant: '#e7e0ec',
    tertiary: '#7d5260',
    tertiaryContainer: '#ffd8e4',
    tertiaryFixed: '#ffd8e4',
    tertiaryFixedDim: '#efb8c8',
  },
  dark: {
    background: '#141218',
    error: '#f2b8b5',
    errorContainer: '#8c1d18',
    inverseOnSurface: '#322f35',
    inversePrimary: '#6750a4',
    inverseSurface: '#e6e0e9',
    onBackground: '#e6e0e9',
    onError: '#601410',
    onErrorContainer: '#f9dedc',
    onPrimary: '#381e72',
    onPrimaryContainer: '#eaddff',
    onPrimaryFixed: '#21005d',
    onPrimaryFixedVariant: '#4f378b',
    onSecondary: '#332d41',
    onSecondaryContainer: '#e8def8',
    onSecondaryFixed: '#1d192b',
    onSecondaryFixedVariant: '#4a4458',
    onSurface: '#e6e0e9',
    onSurfaceVariant: '#cac4d0',
    onTertiary: '#492532',
    onTertiaryContainer: '#ffd8e4',
    onTertiaryFixed: '#31111d',
    onTertiaryFixedVariant: '#633b48',
    outline: '#938f99',
    outlineVariant: '#49454f',
    primary: '#d0bcff',
    primaryContainer: '#4f378b',
    primaryFixed: '#eaddff',
    primaryFixedDim: '#d0bcff',
    scrim: '#000000',
    secondary: '#ccc2dc',
    secondaryContainer: '#4a4458',
    secondaryFixed: '#e8def8',
    secondaryFixedDim: '#ccc2dc',
    shadow: '#000000',
    surface: '#141218',
    surfaceBright: '#3b383e',
    surfaceContainer: '#211f26',
    surfaceContainerHigh: '#2b2930',
    surfaceContainerHighest: '#36343b',
    surfaceContainerLow: '#1d1b20',
    surfaceContainerLowest: '#0f0d13',
    surfaceDim: '#141218',
    surfaceVariant: '#49454f',
    tertiary: '#efb8c8',
    tertiaryContainer: '#633b48',
    tertiaryFixed: '#ffd8e4',
    tertiaryFixedDim: '#efb8c8',
  },
};

// MCU 0.4.0 只有这四个变体支持 2025 规范；平台与对比度使用规范默认值（phone / 0）。
const schemes = new Map<string, typeof SchemeTonalSpot>([
  ['tonal-spot', SchemeTonalSpot],
  ['expressive', SchemeExpressive],
  ['vibrant', SchemeVibrant],
  ['neutral', SchemeNeutral],
]);

function schemeKey(seed: string, variant: string, dark: boolean): string {
  return `${seed.toLowerCase()}|${variant}|${dark}`;
}

// 预览和最终写入 CSS 共用 Scheme，按插入顺序淘汰旧种子。
const schemeCache = new Map<string, SchemeTonalSpot>();
const MAX_SCHEME_CACHE = 32;

function getScheme(seed: string, variant: string, dark: boolean) {
  const key = schemeKey(seed, variant, dark);
  const cached = schemeCache.get(key);
  if (cached) return cached;
  const Scheme = schemes.get(variant) ?? SchemeTonalSpot;
  const scheme = new Scheme(Hct.fromInt(argbFromHex(seed)), dark, 0, '2025', 'phone');
  return remember(schemeCache, key, scheme, MAX_SCHEME_CACHE);
}

export function m3RoleCss(seed: string, variant: string, dark: boolean): string {
  // gm3 是主题内置静态预设，不生成任何动态角色变量，避免覆盖主题默认配色。
  if (variant === 'gm3') return '';
  if (variant === 'baseline') {
    const key = `roles|baseline|${dark}`;
    const cached = cache.get(key);
    if (cached !== undefined) return cached;
    const colors = BASELINE_COLORS[dark ? 'dark' : 'light'];
    const css = ROLES.map((role) => {
      const name = role.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase());
      return `--md-sys-color-${name}: ${colors[role]};`;
    });
    return remember(cache, key, css.join(' '));
  }
  const key = `roles|${schemeKey(seed, variant, dark)}`;
  const cached = cache.get(key);
  if (cached !== undefined) return cached;

  const scheme = getScheme(seed, variant, dark);
  const css = ROLES.map((role) => {
    const name = role.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase());
    return `--md-sys-color-${name}: ${hexFromArgb(scheme[role])};`;
  });
  return remember(cache, key, css.join(' '));
}

export interface M3SchemeRoles {
  primary: string;
  onPrimary: string;
  secondary: string;
  onSecondary: string;
  tertiary: string;
  onTertiary: string;
  /** 取色浮层的 M3 Expressive 菜单分组色（surface-container-low）。 */
  surfaceContainerLow: string;
  /** 菜单选中项容器色（Expressive 标准菜单使用 tertiary-container）。 */
  tertiaryContainer: string;
  onTertiaryContainer: string;
}

const previewCache = new Map<string, M3SchemeRoles>();

// gm3 是主题内置静态基线色（@material/web 静态角色），不随种子计算；
// 取色菜单仍需要它的容器角色，避免锁定态退回非规范的 primary 混色。
const GM3_ROLES: Record<'light' | 'dark', M3SchemeRoles> = {
  light: {
    primary: '#0b57d0',
    onPrimary: '#ffffff',
    secondary: '#00639b',
    onSecondary: '#ffffff',
    tertiary: '#146c2e',
    onTertiary: '#ffffff',
    surfaceContainerLow: '#f8fafd',
    tertiaryContainer: '#c4eed0',
    onTertiaryContainer: '#072711',
  },
  dark: {
    primary: '#a8c7fa',
    onPrimary: '#062e6f',
    secondary: '#7fcfff',
    onSecondary: '#003355',
    tertiary: '#6dd58c',
    onTertiary: '#0a3818',
    surfaceContainerLow: '#1b1b1b',
    tertiaryContainer: '#0f5223',
    onTertiaryContainer: '#c4eed0',
  },
};

function baselineRoles(dark: boolean): M3SchemeRoles {
  const colors = BASELINE_COLORS[dark ? 'dark' : 'light'];
  return {
    primary: colors.primary,
    onPrimary: colors.onPrimary,
    secondary: colors.secondary,
    onSecondary: colors.onSecondary,
    tertiary: colors.tertiary,
    onTertiary: colors.onTertiary,
    surfaceContainerLow: colors.surfaceContainerLow,
    tertiaryContainer: colors.tertiaryContainer,
    onTertiaryContainer: colors.onTertiaryContainer,
  };
}

const BASELINE_ROLES = { light: baselineRoles(false), dark: baselineRoles(true) };

const onSeedCache = new Map<string, string>();

function wcagLuminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// 浮层的 12px 小字需要 4.5 对比度，优先取种子色调的 tone 20 / 98，两者都不够时退回纯黑或纯白。
export function onSeedTextColor(hex: string): string {
  const key = hex.toLowerCase();
  const cached = onSeedCache.get(key);
  if (cached) return cached;
  const palette = TonalPalette.fromInt(argbFromHex(key));
  const darkText = hexFromArgb(palette.tone(20));
  const lightText = hexFromArgb(palette.tone(98));
  const lBg = wcagLuminance(key);
  const contrast = (l: number) => (Math.max(lBg, l) + 0.05) / (Math.min(lBg, l) + 0.05);
  const rDark = contrast(wcagLuminance(darkText));
  const rLight = contrast(wcagLuminance(lightText));
  let fg = rDark >= rLight ? darkText : lightText;
  if (Math.max(rDark, rLight) < 4.5) fg = contrast(0) >= contrast(1) ? '#000000' : '#ffffff';
  return remember(onSeedCache, key, fg, 128);
}

/** 取色面板内的色板预览：与实际注入的 scheme 同源，避免预览色和生效色两套算法。 */
export function m3SchemeRoles(seed: string, variant: string | undefined, dark: boolean): M3SchemeRoles {
  if (variant === 'gm3') return GM3_ROLES[dark ? 'dark' : 'light'];
  if (variant === 'baseline') return BASELINE_ROLES[dark ? 'dark' : 'light'];
  const selected = variant ?? 'tonal-spot';
  const key = `preview|${schemeKey(seed, selected, dark)}`;
  const cached = previewCache.get(key);
  if (cached) return cached;
  const scheme = getScheme(seed, selected, dark);
  const roles: M3SchemeRoles = {
    primary: hexFromArgb(scheme.primary),
    onPrimary: hexFromArgb(scheme.onPrimary),
    secondary: hexFromArgb(scheme.secondary),
    onSecondary: hexFromArgb(scheme.onSecondary),
    tertiary: hexFromArgb(scheme.tertiary),
    onTertiary: hexFromArgb(scheme.onTertiary),
    surfaceContainerLow: hexFromArgb(scheme.surfaceContainerLow),
    tertiaryContainer: hexFromArgb(scheme.tertiaryContainer),
    onTertiaryContainer: hexFromArgb(scheme.onTertiaryContainer),
  };
  return remember(previewCache, key, roles);
}

export const m3PaletteExtension: PaletteExtension = {
  id: 'm3',
  generate(seed, rule, runtime) {
    if (!runtime.scheme) return m3PaletteCss(seed, rule.tones);
    return m3RoleCss(seed, runtime.scheme, Boolean(runtime.dark));
  },
};

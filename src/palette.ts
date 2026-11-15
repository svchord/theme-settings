import { Hct, SchemeContent, argbFromHex, hexFromArgb } from '@material/material-color-utilities';

/**
 * 主题可能引用到的全部 tone。neutral 用到 4/6/12/17/22/24/87/92/94/96 这几档，
 * 其余色族只用整十档；统一按并集输出，多出的声明不会被引用，也不会影响渲染。
 */
const DEFAULT_TONES = [0, 4, 6, 10, 12, 17, 20, 22, 24, 30, 40, 50, 60, 70, 80, 87, 90, 92, 94, 95, 96, 98, 99, 100];

const FAMILIES = ['primary', 'secondary', 'tertiary', 'neutral', 'neutral-variant', 'error'] as const;

const cache = new Map<string, string>();

/**
 * 种子色 → `--md-ref-palette-*` 声明串。
 *
 * M3 的 sys-color 是「角色 → 某 palette 的某 tone」的静态映射（见架构 §6.2），
 * 所以只覆盖 palette，48 个颜色角色通过 var() 自动跟随，不需要重算角色值。
 * palette 与明暗无关，一套值同时服务亮暗。
 */
export function m3PaletteCss(seed: string, tones: readonly number[] = DEFAULT_TONES): string {
  const key = seed.toLowerCase() + '|' + tones.join(',');
  const cached = cache.get(key);
  if (cached !== undefined) return cached;

  // 用 SchemeContent 而不是 SchemeTonalSpot：前者保留种子色自身的 chroma，
  // 主题内置色板（src/tokens/material/_palette.scss）就是用它按 #1A73E8 生成的，
  // 换回 TonalSpot 会让默认种子也算出另一套值。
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
  cache.set(key, css);
  return css;
}

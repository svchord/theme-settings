import type { PaletteApplyRule } from '../config/types';

/** 处理 palette apply 的 generator；核心不依赖具体的色彩体系。 */
export interface PaletteRuntime {
  scheme?: string;
  dark?: boolean;
}

export interface PaletteExtension {
  id: string;
  generate(seed: string, rule: PaletteApplyRule, runtime: PaletteRuntime): string;
}

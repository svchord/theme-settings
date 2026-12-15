import type { ApplyRule } from '../config/types';

/** 处理某个 ApplyRule 的 palette generator；核心不依赖具体的色彩体系。 */
export interface PaletteExtension {
  id: string;
  generate(seed: string, rule: ApplyRule, scheme?: string, dark?: boolean): string;
}

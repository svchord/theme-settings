import { m3PaletteExtension } from './m3-palette';
import { rippleFeature } from './ripple';
import { sliderFeature } from './slider';
import type { PaletteExtension } from '../apply/types';
import type { ThemeFeature } from './types';

export const paletteExtensions: ReadonlyMap<string, PaletteExtension> = new Map([
  [m3PaletteExtension.id, m3PaletteExtension],
]);

export const themeFeatures: ReadonlyMap<string, ThemeFeature> = new Map([
  [rippleFeature.id, rippleFeature],
  [sliderFeature.id, sliderFeature],
]);

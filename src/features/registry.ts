import { dialogIdFeature } from './dialog-id';
import { dockAnimFeature } from './dock-anim';
import { installProgressFeature } from './install-progress';
import { layoutCornersFeature } from './layout-corners';
import { menuAnimFeature } from './menu-anim';
import { m3PaletteExtension } from './m3-palette';
import { popupAnimFeature } from './popup-anim';
import { rippleFeature } from './ripple';
import { scrollCapsuleFeature } from './scroll-capsule';
import { sliderFeature } from './slider';
import { submenuAnimFeature } from './submenu-anim';
import { avTabIndicatorFeature } from './tab-bar/av-tab-indicator';
import { tabAnimFeature } from './tab-bar/tab-anim';
import { tabBarFeature } from './tab-bar/tab-bar';
import type { PaletteExtension } from '../apply/types';
import type { ThemeFeature } from './types';

export const paletteExtensions: ReadonlyMap<string, PaletteExtension> = new Map([
  [m3PaletteExtension.id, m3PaletteExtension],
]);

export const themeFeatures = new Map<string, ThemeFeature>([
  [rippleFeature.id, rippleFeature],
  [sliderFeature.id, sliderFeature],
  [scrollCapsuleFeature.id, scrollCapsuleFeature],
  [dialogIdFeature.id, dialogIdFeature],
  [installProgressFeature.id, installProgressFeature],
  [layoutCornersFeature.id, layoutCornersFeature],
  [tabBarFeature.id, tabBarFeature],
  [tabAnimFeature.id, tabAnimFeature],
  [avTabIndicatorFeature.id, avTabIndicatorFeature],
  [dockAnimFeature.id, dockAnimFeature],
  [menuAnimFeature.id, menuAnimFeature],
  [submenuAnimFeature.id, submenuAnimFeature],
  [popupAnimFeature.id, popupAnimFeature],
]);

/** 允许其他主题/插件追加 feature；同名冲突直接报错，避免静默覆盖。 */
export function registerThemeFeature(feature: ThemeFeature): void {
  if (themeFeatures.has(feature.id)) throw new Error('theme feature "' + feature.id + '" 已注册');
  themeFeatures.set(feature.id, feature);
}

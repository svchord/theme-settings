import { bulletLineFeature } from './bullet-line';
import { dialogIdFeature } from './dialog-id';
import { dockAnimFeature } from './dock-anim';
import { installProgressFeature } from './install-progress';
import { layoutCornersFeature } from './layout-corners';
import { menuAnimFeature } from './menu-anim';
import { m3PaletteExtension } from './m3-palette';
import { popupAnimFeature } from './popup-anim';
import { previewZoomFeature } from './preview-zoom';
import { rippleFeature } from './ripple';
import { scrollCapsuleFeature } from './scroll-capsule';
import { selectFeature } from './select';
import { sliderFeature } from './slider';
import { submenuAnimFeature } from './submenu-anim';
import { switchFeature } from './switch';
import { avTabIndicatorFeature } from './tab-bar/av-tab-indicator';
import { tabAnimFeature } from './tab-bar/tab-anim';
import { tabBarFeature } from './tab-bar/tab-bar';
import { topbarLogoFeature } from './topbar-logo';
import type { PaletteExtension } from '../apply/types';
import type { ThemeFeature } from './types';

export const paletteExtensions: ReadonlyMap<string, PaletteExtension> = new Map([
  [m3PaletteExtension.id, m3PaletteExtension],
]);

export const featureRegistry: ReadonlyMap<string, ThemeFeature> = new Map([
  [rippleFeature.id, rippleFeature],
  [sliderFeature.id, sliderFeature],
  [switchFeature.id, switchFeature],
  [selectFeature.id, selectFeature],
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
  [previewZoomFeature.id, previewZoomFeature],
  [topbarLogoFeature.id, topbarLogoFeature],
  [bulletLineFeature.id, bulletLineFeature],
]);

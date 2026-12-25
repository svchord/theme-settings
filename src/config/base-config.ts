import { ENV_TOOLBAR_MERGE } from '../env';
import type { ThemeConfig } from './types';

/** 内置页签与内置配置项 id 是保留命名空间，主题配置不能占用或整段替换。 */
export const BASE_TAB_ID = '__base__';

export const TAB_STYLE_ITEM_ID = 'tabStyle';
export const TAB_STYLE_CHROME = 'chrome';
export const TAB_ANIM_ITEM_ID = 'tabAnim';
export const MENU_ANIM_ITEM_ID = 'menuAnim';
export const SUBMENU_ANIM_ITEM_ID = 'submenuAnim';
export const POPUP_ANIM_ITEM_ID = 'popupAnim';

export const baseConfig: ThemeConfig = {
  tabs: [
    {
      id: BASE_TAB_ID,
      title: { default: 'Built-in', 'zh-CN': '内置' },
      icon: 'iconLayoutGrid',
      groups: [
        {
          id: 'tabbar',
          title: { default: 'Tab bar', 'zh-CN': '页签栏' },
          items: [
            {
              id: 'tabStyle',
              type: 'select',
              title: { default: 'Tab bar style', 'zh-CN': '页签栏样式' },
              description: {
                default: 'Chrome: the plugin owns the tab geometry. Classic: back to the theme.',
                'zh-CN': 'Chrome 由插件接管页签几何，经典交回主题。',
              },
              default: 'chrome',
              options: [
                { value: 'chrome', label: { default: 'Chrome', 'zh-CN': 'Chrome' } },
                { value: 'classic', label: { default: 'Classic', 'zh-CN': '经典' } },
              ],
              /* 顶栏融合关闭时页签栏落在工具栏下面，Chrome 几何没有意义：禁用并说明原因，
                 生效值临时钉成 classic，不写回存储。 */
              disabledWhen: [
                {
                  when: { [ENV_TOOLBAR_MERGE]: false },
                  reason: {
                    default: 'Requires “merge tabs into the top bar” (Settings → Appearance).',
                    'zh-CN': '需要开启「页签融合至顶栏」（设置 → 外观）。',
                  },
                },
              ],
              force: { value: 'classic', when: { [ENV_TOOLBAR_MERGE]: false } },
              apply: { kind: 'attribute', name: 'data-ts-tab-style' },
            },
            {
              id: TAB_ANIM_ITEM_ID,
              type: 'switch',
              title: { default: 'Smoother tab animation', 'zh-CN': '页签开合动画优化' },
              description: {
                default:
                  'Tabs ease aside while opening or closing, and the editor renders after the animation. Off hands it back to SiYuan.',
                'zh-CN': '开合页签时相邻页签平滑让位，内容等动画结束再渲染；关闭则交回思源。',
              },
              default: true,
              showWhen: { [TAB_STYLE_ITEM_ID]: TAB_STYLE_CHROME, [ENV_TOOLBAR_MERGE]: true },
            },
          ],
        },
        {
          id: 'dock',
          title: { default: 'Dock', 'zh-CN': '停靠栏' },
          items: [
            {
              id: 'dockAnim',
              type: 'switch',
              title: { default: 'Smoother dock animation', 'zh-CN': '侧窗动画优化' },
              description: {
                default: 'Side panels animate when opening, closing, or switching between pinned and floating.',
                'zh-CN': '侧窗开合、固定与浮动切换带过渡。',
              },
              default: true,
            },
          ],
        },
        {
          id: 'menu',
          title: { default: 'Menu', 'zh-CN': '菜单' },
          items: [
            {
              id: MENU_ANIM_ITEM_ID,
              type: 'switch',
              title: { default: 'Smoother menu animation', 'zh-CN': '菜单动画优化' },
              description: {
                default:
                  'Menus and declared menu-style plugin popups fade and grow in from the pointer, and animate out on close.',
                'zh-CN': '菜单及声明为菜单式浮层的插件弹窗从指针位置缩放进场、关闭时演退场动画。',
              },
              default: true,
            },
            {
              id: SUBMENU_ANIM_ITEM_ID,
              type: 'switch',
              title: { default: 'Submenu animation', 'zh-CN': '子菜单动画' },
              description: {
                default:
                  'Animate submenus when they open or close. Rapid hovering can stack motion and may cause dizziness; leave off if you are sensitive to motion.',
                'zh-CN': '子菜单展开、收起时播放动画。快速切换会叠加多层动效，可能引起眩晕；对动效敏感者建议关闭。',
              },
              default: false,
              showWhen: { [MENU_ANIM_ITEM_ID]: true },
            },
            {
              id: POPUP_ANIM_ITEM_ID,
              type: 'switch',
              title: { default: 'Popup animation', 'zh-CN': '浮层动画' },
              description: {
                default:
                  'Animate menu-like popups (slash menu, code language list, database dropdowns) with the same motion as menus. Off by default; turn off if you are sensitive to motion.',
                'zh-CN':
                  '让长得像菜单的浮层（斜杠菜单、代码语言列表、数据库下拉）跟随菜单同一套动效。默认关闭；对动效敏感者可保持关闭。',
              },
              default: false,
              showWhen: { [MENU_ANIM_ITEM_ID]: true },
            },
          ],
        },
        {
          id: 'editor',
          title: { default: 'Editor', 'zh-CN': '编辑' },
          items: [
            {
              id: 'bulletLine',
              type: 'switch',
              title: { default: 'List bullet line', 'zh-CN': '列表子弹线' },
              description: {
                default:
                  'Highlight the bullets along the caret’s list hierarchy and connect them with curved guide lines. Works with any theme.',
                'zh-CN': '高亮光标所在列表层级链路上的圆点，并用圆角连线串起来；跨主题生效。',
              },
              default: false,
            },
            {
              id: 'bulletLineColor',
              type: 'color',
              title: { default: 'Bullet line color', 'zh-CN': '子弹线颜色' },
              description: {
                default:
                  'Follows the theme primary color by default. Click to pick a custom color, or Reset in the picker to follow the theme again.',
                'zh-CN': '默认跟随宿主主色；点击色块单独选色，在弹窗里点「重置」恢复跟随主色。',
              },
              default: 'theme',
              showWhen: { bulletLine: true },
              apply: { kind: 'variable', name: '--ts-bullet-line-color' },
            },
          ],
        },
      ],
    },
  ],
  features: [
    { id: 'tab-bar', when: { [TAB_STYLE_ITEM_ID]: TAB_STYLE_CHROME } },
    { id: 'tab-anim', when: { [TAB_STYLE_ITEM_ID]: TAB_STYLE_CHROME, [TAB_ANIM_ITEM_ID]: true } },
    { id: 'av-tab-indicator' },
    { id: 'dock-anim', when: { dockAnim: true } },
    { id: 'menu-anim', when: { [MENU_ANIM_ITEM_ID]: true } },
    { id: 'submenu-anim', when: { [MENU_ANIM_ITEM_ID]: true, [SUBMENU_ANIM_ITEM_ID]: true } },
    { id: 'popup-anim', when: { [MENU_ANIM_ITEM_ID]: true, [POPUP_ANIM_ITEM_ID]: true } },
    { id: 'bullet-line', when: { bulletLine: true } },
  ],
  texts: {},
};

export function baseItemIds(base: ThemeConfig = baseConfig): Set<string> {
  return new Set(base.tabs.flatMap((tab) => tab.groups.flatMap((group) => group.items.map((item) => item.id))));
}

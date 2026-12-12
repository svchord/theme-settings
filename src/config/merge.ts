import { ENV_TOOLBAR_MERGE } from '../env';
import type { ConfigTab, FeatureEntry, TextTable, ThemeConfig } from './types';
import { allItems } from './parse';

/**
 * 插件自带配置：和主题的 theme-setting.json 完全同构，随代码发布。
 *
 * 主题只能声明自己需要的能力，插件自己的功能（纯 CSS 开关或带 JS 的）
 * 写在这里，不依赖任何主题声明——否则换个没有 theme-setting.json 的主题
 * 插件就什么都不能开。
 *
 * 合并语义：主题优先。同 id 的 tab 由主题整段替换，features 按 key 覆盖。
 */
export const BASE_TAB_ID = '__base__';

/** 页签栏样式开关：既是写属性的配置项，也是 tab-bar / tab-anim 的挂载条件。 */
export const TAB_STYLE_ITEM_ID = 'tabStyle';
export const TAB_STYLE_CHROME = 'chrome';
/** 页签开合动画开关；只在 chrome 样式下有意义，见下面的 showWhen。 */
export const TAB_ANIM_ITEM_ID = 'tabAnim';

/** 菜单动画开关；子菜单动画依赖它。 */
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
              /* 顶栏融合关闭时页签栏落在工具栏下面，Chrome 那套几何没有意义：
               控件禁用而不是隐藏——用户得知道这个选项存在、现在为什么选不了；
               实际生效的值钉成 classic。force 不写回存储，
               重新打开融合时用户原来选的 chrome 自动回来。 */
              disabledWhen: {
                when: { [ENV_TOOLBAR_MERGE]: false },
                reason: {
                  default: 'Requires “merge tabs into the top bar” (Settings → Appearance).',
                  'zh-CN': '需要开启「页签融合至顶栏」（设置 → 外观）。',
                },
              },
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
                default: 'Menus fade and grow in from the pointer, and animate out on close.',
                'zh-CN': '菜单从指针位置缩放进场、关闭时演退场动画。',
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
      ],
    },
  ],
  /* 只有 tab-bar / tab-anim 是跨主题的内置功能：页签栏几何和开合动画都属于插件，
   * 换到任何主题都该在。
   * 其余 feature（ripple / slider / scroll-capsule / dialog-id / install-progress）
   * 是这套主题的设计语言的一部分，由主题的 theme-setting.json 声明——
   * 切到别的主题时就该跟着消失，不该由插件强加。
   *
   * when 让 feature 跟着自己的开关挂载：切到 classic 时两个都卸载；只关掉动画
   * 开关时只卸载 tab-anim（观察器、addTab 补丁一起回收），几何样式保留。 */
  features: [
    { id: 'tab-bar', when: { [TAB_STYLE_ITEM_ID]: TAB_STYLE_CHROME } },
    { id: 'tab-anim', when: { [TAB_STYLE_ITEM_ID]: TAB_STYLE_CHROME, [TAB_ANIM_ITEM_ID]: true } },
    /* 数据库视图切换条（av__views）的指示条滑动，和顶栏页签样式无关。 */
    { id: 'av-tab-indicator' },
    /* 内容页四角归属按几何打标，主题的 side-merge 圆角读这个属性。 */
    { id: 'layout-corners' },
    { id: 'dock-anim', when: { dockAnim: true } },
    { id: 'menu-anim', when: { [MENU_ANIM_ITEM_ID]: true } },
    { id: 'submenu-anim', when: { [MENU_ANIM_ITEM_ID]: true, [SUBMENU_ANIM_ITEM_ID]: true } },
    { id: 'popup-anim', when: { [MENU_ANIM_ITEM_ID]: true, [POPUP_ANIM_ITEM_ID]: true } },
  ],
  texts: {},
};

/** 内置配置项 id 集合：这些值写 __base__ 命名空间，跨主题共享。 */
export function baseItemIds(base: ThemeConfig = baseConfig): Set<string> {
  return new Set(allItems(base).map((item) => item.id));
}

/**
 * 内置 tab 固定排在最前，主题自己的 tab 跟在后面。
 *
 * 内置 tab 放的是跨主题都成立的开关（目前是页签栏样式），它是面板的固定入口，
 * 不该随主题不同而漂到末尾；同名 tab 仍用主题的，不重复追加。
 */
function mergeTabs(base: ConfigTab[], theme: ConfigTab[]): ConfigTab[] {
  const themeIds = new Set(theme.map((tab) => tab.id));
  return [...base.filter((tab) => !themeIds.has(tab.id)), ...theme];
}

function mergeTexts(base: TextTable, theme: TextTable): TextTable {
  return { ...base, ...theme };
}

/** 同 id 的主题优先，内置的补充在后。 */
function mergeFeatures(base: FeatureEntry[] = [], theme: FeatureEntry[] = []): FeatureEntry[] {
  const themeIds = new Set(theme.map((entry) => entry.id));
  return [
    /* 主题没写 when 时继承内置的：挂载条件是 feature 自带的约束（如 tab-bar 只在
     * chrome 样式下有意义），换主题改 options 不该把它一起丢掉。 */
    ...theme.map((entry) => {
      const builtin = base.find((candidate) => candidate.id === entry.id);
      return entry.when || !builtin?.when ? entry : { ...entry, when: builtin.when };
    }),
    ...base.filter((entry) => !themeIds.has(entry.id)),
  ];
}

/**
 * 把内置配置叠在主题配置之上。主题为 null 时也返回内置部分，
 * 这样插件在任何主题下都有可渲染的设置项。
 */
export function mergeConfigs(theme: ThemeConfig | null, base: ThemeConfig = baseConfig): ThemeConfig {
  if (!theme) return { ...base, tabs: [...base.tabs] };

  return {
    ...(theme.title ? { title: theme.title } : {}),
    tabs: mergeTabs(base.tabs, theme.tabs),
    features: mergeFeatures(base.features, theme.features),
    texts: mergeTexts(base.texts, theme.texts),
  };
}

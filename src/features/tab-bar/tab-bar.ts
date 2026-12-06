import { insertStyle } from '../../lifecycle';
import type { ThemeFeature } from '../types';
import tabBarCss from './tab-bar.scss?inline';

/**
 * Chrome 页签栏的几何与配色。
 *
 * 只管「长什么样」：等宽、间距、高度、圆角、右侧按钮条。开合动画在 tab-anim
 * 里，两者分开挂载——想要 Chrome 几何但不要动画时可以只开这个。
 *
 * 样式属于插件，不属于任何主题：换主题只要装上本插件就能拿到同一套页签。
 * 配色只用思源原生的 --b3-theme-* 变量，插件不定义也不读取任何主题侧变量。
 */
export const tabBarFeature: ThemeFeature = {
  id: 'tab-bar',
  title: { default: 'Tab bar', 'zh-CN': '页签栏' },
  mount({ disposables }) {
    /* 样式表跟着 feature 走：切到 classic 时整份回收，页面回到思源默认页签。 */
    disposables.add(insertStyle('theme-tab-bar', tabBarCss));
  },
};

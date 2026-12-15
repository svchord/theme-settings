import { insertStyle, toDisposable } from '../lifecycle';
import { watchDocks } from './dock/host';
import type { ThemeFeature } from './types';
import dockAnimCss from './dock-anim.scss?inline';

export const dockAnimFeature: ThemeFeature = {
  id: 'dock-anim',
  mount({ root, disposables }) {
    // 属性表示功能已经挂载。由设置项写会因默认值省略而丢失。
    root.setAttribute('data-ts-dock-anim', 'on');
    disposables.add(toDisposable(() => root.removeAttribute('data-ts-dock-anim')));
    disposables.add(insertStyle('theme-settings-dock-anim', dockAnimCss));
    watchDocks(disposables);
  },
};

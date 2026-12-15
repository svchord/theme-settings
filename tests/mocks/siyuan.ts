/* 'siyuan' 包只发类型、没有运行时代码（运行时由宿主注入全局）。测试里用这个
 * 最小替身顶上，否则任何 import 到宿主 API 的模块都加载不了。 */

export const dialogInstances: Dialog[] = [];

export class Dialog {
  element: HTMLElement;
  destroyed = false;

  private readonly onDestroy?: () => void;

  constructor(options: { destroyCallback?: () => void }) {
    this.onDestroy = options.destroyCallback;
    const element = document.createElement('div');
    element.className = 'b3-dialog';
    const body = document.createElement('div');
    body.className = 'b3-dialog__body';
    element.append(body);
    document.body.append(element);
    this.element = element;
    dialogInstances.push(this);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.element.remove();
    this.onDestroy?.();
  }
}

export class Plugin {}

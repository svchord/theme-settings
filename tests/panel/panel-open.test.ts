import { beforeEach, describe, expect, it } from 'vitest';
/* 走相对路径拿替身里的实例表：'siyuan' 在 tsc 眼里只有类型，没有这个导出。 */
import { dialogInstances } from '../mocks/siyuan';
import { SettingPanel } from '@/panel/panel';

function makePanel(): SettingPanel {
  const panel = new SettingPanel({ title: '设置' });
  panel.setTabs([{ id: 'main', title: 'main', groups: [{ items: [document.createElement('div')] }] }]);
  return panel;
}

describe('SettingPanel 开关状态', () => {
  beforeEach(() => {
    dialogInstances.length = 0;
    document.body.textContent = '';
    /* jsdom 没有 matchMedia，isMobileFrontend 会走它兜底。 */
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
  });

  it('用户关掉对话框后 isOpen 必须变成 false', () => {
    const panel = makePanel();
    panel.open();
    expect(panel.isOpen()).toBe(true);

    /* 思源关闭弹窗是它自己 destroy 的，我们手上那个实例还在。 */
    document.querySelector('.b3-dialog')?.remove();
    expect(panel.isOpen()).toBe(false);
  });

  it('关掉之后再 refresh 不能把面板重新建出来', () => {
    const panel = makePanel();
    panel.open();
    document.querySelector('.b3-dialog')?.remove();

    panel.refresh();
    expect(document.querySelectorAll('.b3-dialog').length).toBe(0);
  });

  it('面板开着时 refresh 会重建，重建后仍然是打开状态', () => {
    const panel = makePanel();
    panel.open();
    const first = document.querySelector('.b3-dialog');
    panel.refresh();
    expect(panel.isOpen()).toBe(true);
    expect(document.querySelector('.b3-dialog')).not.toBe(first);
  });
});

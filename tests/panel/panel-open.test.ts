import { beforeEach, describe, expect, it, vi } from 'vitest';
/* 走相对路径拿替身里的实例表：'siyuan' 在 tsc 眼里只有类型，没有这个导出。 */
import { dialogInstances } from '../mocks/siyuan';
import { SettingPanel } from '@/panel/panel';

function makePanel(tabIds: string[] = ['main']): SettingPanel {
  const panel = new SettingPanel({ title: '设置' });
  panel.setTabs(
    tabIds.map((id) => ({
      id,
      title: id,
      groups: [{ items: [document.createElement('div')] }],
    }))
  );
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

  it.each([false, true])('移动抽屉等待自身退场结束，减少动态时同步移除，reduce=%s', (reduce) => {
    document.documentElement.dataset.frontend = 'mobile';
    vi.stubGlobal('matchMedia', () => ({ matches: reduce }));
    vi.useFakeTimers();
    const panel = makePanel();
    try {
      panel.open();
      const drawer = document.querySelector<HTMLElement>('.side-panel--all')!;
      expect(drawer.style.transition).toContain(reduce ? 'none' : '450ms');
      const back = drawer.querySelector('.toolbar__icon')!;
      back.dispatchEvent(new Event('click'));
      if (!reduce) {
        expect(drawer.style.transition).toContain('149ms');
        const end = () => Object.assign(new Event('transitionend', { bubbles: true }), { propertyName: 'transform' });
        back.dispatchEvent(end());
        expect(drawer.isConnected).toBe(true);
        drawer.dispatchEvent(end());
      }
      expect(drawer.isConnected).toBe(false);
      expect(panel.isOpen()).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      panel.destroy();
      delete document.documentElement.dataset.frontend;
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it('移动端点击返回即通知保存，退场期间重开也不会清空新面板', () => {
    document.documentElement.dataset.frontend = 'mobile';
    const onClose = vi.fn();
    const panel = new SettingPanel({ title: '设置', onClose });
    try {
      panel.open();
      document.querySelector('.side-panel--all .toolbar__icon')!.dispatchEvent(new Event('click'));
      expect(onClose).toHaveBeenCalledOnce();
      expect(panel.isOpen()).toBe(false);
      const row = document.createElement('div');
      panel.setTabs([{ id: 'main', title: 'Main', groups: [{ items: [row] }] }]);
      panel.open();
      expect(row.isConnected).toBe(true);
      expect(document.querySelectorAll('.side-panel--all')).toHaveLength(1);
      expect(onClose).toHaveBeenCalledOnce();
    } finally {
      panel.destroy();
      delete document.documentElement.dataset.frontend;
    }
  });

  it('宿主移除对话框后 isOpen 为 false，刷新不重建', () => {
    const panel = makePanel();
    panel.open();
    expect(panel.isOpen()).toBe(true);

    /* 思源关闭弹窗是它自己 destroy 的，我们手上那个实例还在。 */
    document.querySelector('.b3-dialog')?.remove();
    expect(panel.isOpen()).toBe(false);
    panel.refresh();
    expect(document.querySelectorAll('.b3-dialog').length).toBe(0);
  });

  it('从没打开过时 refresh 也不能建面板', () => {
    const panel = makePanel();
    panel.refresh();
    expect(panel.isOpen()).toBe(false);
    expect(document.querySelectorAll('.b3-dialog').length).toBe(0);
  });

  it('面板开着时 refresh 原地重绘，复用同一个 Dialog', () => {
    const panel = makePanel();
    panel.open();
    const first = document.querySelector('.b3-dialog');
    panel.refresh();
    expect(panel.isOpen()).toBe(true);
    expect(document.querySelector('.b3-dialog')).toBe(first);
  });

  it('切到没有原页签的主题时回退到可见的首项', () => {
    const panel = makePanel(['__base__', 'appearance']);
    panel.open();
    document.querySelector<HTMLElement>('.config__side [data-name="appearance"]')?.click();
    panel.setTabs([{ id: '__base__', title: '内置', groups: [{ items: [document.createElement('div')] }] }]);
    panel.refresh();
    expect(document.querySelector('.config__tab-container:not(.fn__none)')?.getAttribute('data-name')).toBe('__base__');
    expect(document.querySelector('.b3-list-item--focus')?.getAttribute('data-name')).toBe('__base__');
  });

  it('搜索和条件隐藏共用宿主的可见末行标记', () => {
    const panel = new SettingPanel({ title: '设置' });
    const items = ['alpha', 'beta', 'gamma'].map((text) => {
      const row = document.createElement('div');
      row.className = 'config-item';
      row.textContent = text;
      return row;
    });
    panel.setTabs([{ id: 'main', title: 'Main', groups: [{ items }] }]);
    panel.open();
    try {
      const search = document.querySelector<HTMLInputElement>('.config__side input')!;
      search.value = 'beta';
      search.dispatchEvent(new Event('input'));
      panel.refresh();
      expect(document.querySelector<HTMLInputElement>('.config__side input')!.value).toBe('beta');
      expect(items.map((row) => row.classList.contains('config-search-hidden'))).toEqual([true, false, true]);
      expect(items.filter((row) => row.classList.contains('config-item--last-visible'))).toEqual([items[1]]);
      items[1].classList.add('fn__none');
      panel.refreshFilter();
      expect(items[1].classList.contains('config-item--last-visible')).toBe(false);
      expect(items[0].closest('.config-group')!.classList.contains('fn__none')).toBe(true);
    } finally {
      panel.destroy();
    }
  });

  it('首组全部隐藏时整组隐藏，下一个可见组拿到首/尾标记', () => {
    const panel = new SettingPanel({ title: '设置' });
    const row1 = document.createElement('div');
    row1.className = 'config-item';
    const row2 = document.createElement('div');
    row2.className = 'config-item';
    panel.setTabs([
      {
        id: 'main',
        title: 'Main',
        groups: [
          { id: 'g1', items: [row1] },
          { id: 'g2', items: [row2] },
        ],
      },
    ]);
    try {
      panel.open();
      row1.classList.add('fn__none');
      panel.refreshFilter();
      const groups = document.querySelectorAll<HTMLElement>('.config-group');
      expect(groups[0].classList.contains('fn__none')).toBe(true);
      expect(groups[0].classList.contains('config-group--first')).toBe(false);
      expect(groups[1].classList.contains('fn__none')).toBe(false);
      expect(groups[1].classList.contains('config-group--first')).toBe(true);
      expect(groups[1].classList.contains('config-group--last')).toBe(true);
    } finally {
      panel.destroy();
    }
  });

  it('直接销毁打开的移动抽屉不会残留 Escape 监听', () => {
    document.documentElement.dataset.frontend = 'mobile';
    const panel = makePanel();
    try {
      panel.open();
      panel.destroy();
      const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      document.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    } finally {
      panel.destroy();
      delete document.documentElement.dataset.frontend;
    }
  });

  it('移动抽屉支持 Esc 关闭并解绑键盘监听', () => {
    document.documentElement.dataset.frontend = 'mobile';
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    vi.useFakeTimers();
    const panel = makePanel();
    const removeSpy = vi.spyOn(document, 'removeEventListener');
    try {
      panel.open();
      const drawer = document.querySelector<HTMLElement>('.side-panel--all')!;
      expect(drawer.isConnected).toBe(true);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      expect(drawer.isConnected).toBe(false);
      expect(removeSpy.mock.calls.some(([type]) => type === 'keydown')).toBe(true);
      expect(panel.isOpen()).toBe(false);
    } finally {
      panel.destroy();
      delete document.documentElement.dataset.frontend;
      vi.useRealTimers();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });

  it('refresh 保住当前页签，不跳回第一个', () => {
    const panel = makePanel(['a', 'b']);
    panel.open();
    const items = () => [...document.querySelectorAll('.config__side .b3-list-item')];
    (items()[1] as HTMLElement).click();

    panel.refresh();
    const focused = items().find((item) => item.classList.contains('b3-list-item--focus'));
    expect(focused?.getAttribute('data-name')).toBe('b');
  });
});

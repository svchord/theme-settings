import { disposePicker, pickerFor } from '@/panel/picker-popup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openColorPicker } from '@/panel/color-panel';
import { SettingPanel } from '@/panel/panel';
import { dialogInstances } from '../mocks/siyuan';

afterEach(() => {
  vi.useRealTimers();
  document.documentElement.removeAttribute('data-frontend');
  dialogInstances.length = 0;
  disposePicker();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe('openColorPicker', () => {
  it('按未缩放尺寸在色块侧边展开，贴边时避让，窄屏居中', () => {
    const anchor = document.createElement('button');
    document.body.append(anchor);
    vi.stubGlobal('innerWidth', 1024);
    vi.stubGlobal('innerHeight', 768);
    const bounds = vi.spyOn(anchor, 'getBoundingClientRect');
    bounds.mockReturnValue(new DOMRect(800, 360, 36, 36));
    openColorPicker({
      title: '种子色',
      value: '#0b57d0',
      defaultValue: '#0b57d0',
      anchor,
      t: (key) => key,
      onChange: vi.fn(),
    });
    const panel = document.querySelector<HTMLElement>('.theme-settings-color-panel')!;
    Object.defineProperties(panel, { offsetWidth: { value: 300 }, offsetHeight: { value: 480 } });
    const position = () => {
      window.dispatchEvent(new Event('resize'));
      return [panel.style.left, panel.style.top];
    };
    expect(position()).toEqual(['492px', '138px']);
    bounds.mockReturnValue(new DOMRect(20, 10, 36, 36));
    expect(position()).toEqual(['64px', '8px']);
    bounds.mockReturnValue(new DOMRect(20, 700, 36, 36));
    document.body.dispatchEvent(new Event('scroll'));
    expect(panel.style.top).toBe('280px');
    vi.stubGlobal('innerWidth', 360);
    expect(position()).toEqual(['30px', '144px']);
  });

  it('Tab 在浮层内循环，Esc 返回色块，无编辑不通知改值', () => {
    const anchor = document.createElement('button');
    document.body.append(anchor);
    const onChange = vi.fn();
    openColorPicker({ title: '种子色', value: '#0b57d0', defaultValue: '#0b57d0', anchor, t: (key) => key, onChange });
    const panel = document.querySelector('.theme-settings-color-panel')!;
    const press = (key: string, shiftKey = false) =>
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true })
      );
    expect(document.activeElement).toBe(panel);
    press('Tab', true);
    expect(document.activeElement).toBe(panel.querySelector('.b3-button:last-child'));
    press('Tab');
    expect(document.activeElement).toBe(panel.querySelector('.theme-settings-color-panel__hero input[type=color]'));
    press('Tab');
    expect(document.activeElement).toBe(panel.querySelector('.theme-settings-color-panel__swatch-card'));
    press('Tab');
    press('Tab');
    press('Tab');
    expect(document.activeElement).toBe(panel.querySelector('.b3-slider'));
    // 当前值等于默认值时「重置」禁用，Tab 循环跳过它落在最后一个滑块与「确定」之间
    panel.querySelector<HTMLButtonElement>('.b3-button:last-child')!.focus();
    press('Tab', true);
    expect(document.activeElement).toBe(panel.querySelectorAll('.b3-slider')[2]);
    press('Escape');
    expect(document.activeElement).toBe(anchor);
    expect(onChange).not.toHaveBeenCalled();
    expect(press('Tab')).toBe(true);
  });
  it('关闭和立即重开取色器时按当前帧衔接并清除旧节点', () => {
    const anchor = document.createElement('button');
    document.body.append(anchor);
    const open = () =>
      openColorPicker({
        title: '色板',
        value: '#0b57d0',
        defaultValue: '#0b57d0',
        anchor,
        t: (key) => key,
        onChange: vi.fn(),
      });
    open();
    const panel = document.querySelector<HTMLElement>('.theme-settings-color-panel')!;
    panel.style.scale = '0.88';
    panel.style.opacity = '0.6';
    panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(panel.style.getPropertyValue('--ts-from-scale')).toBe('0.88');
    expect(panel.style.getPropertyValue('--ts-from-opacity')).toBe('0.6');
    panel.style.scale = '0.85';
    panel.style.opacity = '0.3';
    open();
    expect(panel.isConnected).toBe(false);
    const next = document.querySelector<HTMLElement>('.theme-settings-color-panel')!;
    expect(next.style.getPropertyValue('--ts-from-scale')).toBe('0.85');
    expect(next.style.getPropertyValue('--ts-from-opacity')).toBe('0.3');
  });

  it.each(['关闭', '刷新', '销毁'])('拖动中%s宿主面板，只有主动关闭提交预览，三张色卡只各写一次标签', (action) => {
    const anchor = document.createElement('button');
    document.documentElement.setAttribute('data-frontend', 'desktop');
    const settings = new SettingPanel({ title: '设置' });
    settings.setTabs([{ id: 'main', title: 'Main', groups: [{ items: [anchor] }] }]);
    settings.open();
    const onChange = vi.fn();
    openColorPicker({
      title: '种子色',
      value: '#0b57d0',
      defaultValue: '#0b57d0',
      anchor,
      t: (key) => key,
      onChange,
    });
    const panel = document.querySelector('.theme-settings-color-panel')!;
    const hue = panel.querySelector<HTMLInputElement>('input[type=range]')!;
    hue.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 5, bubbles: true }));
    const observer = new MutationObserver(() => {});
    observer.observe(panel.querySelector('.theme-settings-color-panel__swatch-row')!, {
      subtree: true,
      attributeFilter: ['aria-label'],
    });
    hue.value = '70';
    hue.dispatchEvent(new Event('input'));
    expect(observer.takeRecords()).toHaveLength(3);
    observer.disconnect();
    expect(onChange).not.toHaveBeenCalled();
    if (action === '关闭') dialogInstances[0].destroy();
    else if (action === '刷新') settings.refresh();
    else settings.destroy();
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 5 }));
    expect(onChange).toHaveBeenCalledTimes(action === '关闭' ? 1 : 0);
    expect(settings.isOpen()).toBe(action === '刷新');
    settings.destroy();
    expect(document.querySelector('.theme-settings-color-panel, #theme-settings-color-style')).toBeNull();
    expect(window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', cancelable: true }))).toBe(true);
  });

  it('滑杆复用宿主 .b3-slider 由 slider 功能装饰，不另画第二条渐变轨道', () => {
    const anchor = document.createElement('button');
    document.body.append(anchor);
    const changes: string[] = [];
    openColorPicker({
      title: '种子色',
      value: '#0b57d0',
      defaultValue: '#0b57d0',
      anchor,
      t: (key) => key,
      onChange: (value) => changes.push(value),
    });

    const panel = document.querySelector<HTMLElement>('.theme-settings-color-panel')!;
    const inputs = Array.from(panel.querySelectorAll<HTMLInputElement>('.b3-slider'));
    expect(inputs).toHaveLength(3);
    for (const input of inputs) {
      // 与宿主 .config-item .config-range 对齐：插件 slider 功能据此注入 M3 轨道与手柄。
      expect(input.parentElement?.classList.contains('config-range__desktop')).toBe(true);
      expect(input.parentElement?.classList.contains('b3-tooltips')).toBe(true);
      expect(input.classList.contains('fn__size200')).toBe(true);
      // 容器 aria-label 给宿主 tooltip 展示「名称 数值 · 含义」
      expect(input.parentElement?.getAttribute('aria-label')).toContain(input.value);
      expect(input.step).toBe('1');
    }
    expect(panel.querySelector('.theme-settings-color-panel__spectrum')).toBeNull();
    const sliderValues = Array.from(panel.querySelectorAll('.theme-settings-color-panel__slider-value')).map(
      (el) => el.textContent
    );
    expect(sliderValues[0]).toMatch(/°$/);
    expect(sliderValues[1]).toMatch(/^\d+$/);
    expect(sliderValues[2]).toMatch(/^\d+$/);

    // 不提供 HEX 文本输入框；原生取色器等离散改值派发 change 同步滑块装饰位置。
    expect(panel.querySelector('input[type=text]')).toBeNull();
    const onChangeEvent = vi.fn();
    panel.addEventListener('change', onChangeEvent);
    const nativeColor = panel.querySelector<HTMLInputElement>('input[type=color]')!;
    nativeColor.value = '#8e24aa';
    nativeColor.dispatchEvent(new Event('input'));
    expect(changes.at(-1)).toBe('#8e24aa');
    expect(onChangeEvent).toHaveBeenCalled();
    expect(inputs[0]!.parentElement?.getAttribute('aria-label')).toContain(inputs[0]!.value);

    const hero = panel.querySelector<HTMLElement>('.theme-settings-color-panel__hero')!;
    const hexSpan = panel.querySelector<HTMLElement>('.theme-settings-color-panel__hero-hex')!;
    expect(hero).not.toBeNull();
    expect(hexSpan.textContent).toBe('#8e24aa');
    expect(hero.style.backgroundColor).toBe('rgb(142, 36, 170)');

    const first = inputs[0]!;
    first.value = '300';
    first.dispatchEvent(new Event('input', { bubbles: true }));
    // 非指针 input（如键盘步进）立即生效，横幅 HEX 读数同步
    expect(changes.at(-1)).not.toBe('#8e24aa');
    expect(changes.at(-1)).toMatch(/^#[0-9a-f]{6}$/);
    expect(hexSpan.textContent).toBe(changes.at(-1));
    expect(first.parentElement?.getAttribute('aria-label')).toContain('300°');
    expect(panel.querySelector('.theme-settings-color-panel__slider-value')?.textContent).toBe('300°');

    const cards = panel.querySelectorAll<HTMLElement>('.theme-settings-color-panel__swatch-card');
    expect(cards).toHaveLength(3);
    for (const card of cards) {
      expect(card.style.backgroundColor).toBeTruthy();
      expect(card.style.color).toBeTruthy();
      expect(card.querySelector('.theme-settings-color-panel__swatch-hex')?.textContent).toMatch(/^#[0-9a-f]{6}$/);
    }

    const reset = panel.querySelector<HTMLButtonElement>('.b3-button--text')!;
    expect(reset.disabled).toBe(false);
    reset.click();
    expect(changes.at(-1)).toBe('#0b57d0');
    expect(reset.disabled).toBe(true);

    panel.querySelector<HTMLElement>('.b3-button:not(.b3-button--text)')?.click();
    /* 退场动画期间节点还挂着，由 animationend / 兜底定时器摘掉。 */
    expect(panel?.classList.contains('theme-settings-color-panel--closing')).toBe(true);
  });

  it('不设非官方预设色点行；色球内原生取色 input 透明铺满以锚定系统弹窗位置', () => {
    const anchor = document.createElement('button');
    document.body.append(anchor);
    const changes: string[] = [];
    openColorPicker({
      title: '种子色',
      value: '#0b57d0',
      defaultValue: '#0b57d0',
      anchor,
      t: (key) => key,
      onChange: (value) => changes.push(value),
    });

    const panel = document.querySelector<HTMLElement>('.theme-settings-color-panel')!;
    expect(panel.querySelector('.theme-settings-color-panel__preset')).toBeNull();
    expect(panel.querySelector('.theme-settings-color-panel__presets')).toBeNull();

    const nativeColor = panel.querySelector<HTMLInputElement>('input[type=color]')!;
    expect(nativeColor).not.toBeNull();
    expect(panel.querySelectorAll('input[type=color]')).toHaveLength(1);
    const hero = panel.querySelector<HTMLElement>('.theme-settings-color-panel__hero')!;
    expect(nativeColor.parentElement).toBe(hero);
    expect(nativeColor.closest('button')).toBeNull();
    expect(nativeColor.tabIndex).toBe(0);
    const cs = getComputedStyle(nativeColor);
    expect(cs.position).toBe('absolute');
    expect(cs.opacity).toBe('0');
    expect(cs.inset).toBe('0px');

    nativeColor.value = '#123456';
    nativeColor.dispatchEvent(new Event('input'));
    expect(changes.at(-1)).toBe('#123456');
    expect(panel.querySelector<HTMLElement>('.theme-settings-color-panel__hero-hex')!.textContent).toBe('#123456');
    expect(hero.style.backgroundColor).toBe('rgb(18, 52, 86)');
  });

  it('原生取色 input 直接铺满横幅承载点击，不做 JS 转发避免重复唤起', () => {
    const inputClick = vi.spyOn(HTMLInputElement.prototype, 'click');
    inputClick.mockImplementation(() => undefined);
    const anchor = document.createElement('button');
    document.body.append(anchor);
    openColorPicker({
      title: '种子色',
      value: '#0b57d0',
      defaultValue: '#0b57d0',
      anchor,
      t: (key) => key,
      onChange: () => undefined,
    });
    const panel = document.querySelector<HTMLElement>('.theme-settings-color-panel')!;
    const nativeColor = panel.querySelector<HTMLInputElement>('input[type=color]')!;
    const hero = panel.querySelector<HTMLElement>('.theme-settings-color-panel__hero')!;
    const label = panel.querySelector<HTMLElement>('.theme-settings-color-panel__hero-label')!;
    expect(nativeColor.parentElement).toBe(hero);
    expect(getComputedStyle(nativeColor).inset).toBe('0px');

    inputClick.mockClear();
    label.click();
    expect(inputClick).not.toHaveBeenCalled();

    inputClick.mockClear();
    nativeColor.click();
    expect(inputClick).toHaveBeenCalledTimes(1);
  });

  it('指针拖动期间只更新本地反馈不改全局主题，松手或关闭一次结算精确最终值', () => {
    const anchor = document.createElement('button');
    document.body.append(anchor);
    const onChange = vi.fn();
    openColorPicker({
      title: '种子色',
      value: '#0b57d0',
      defaultValue: '#0b57d0',
      anchor,
      t: (key) => key,
      onChange,
    });

    const panel = document.querySelector<HTMLElement>('.theme-settings-color-panel')!;
    const hue = panel.querySelectorAll<HTMLInputElement>('.b3-slider')[0]!;
    const hexText = panel.querySelector<HTMLElement>('.theme-settings-color-panel__hero-hex')!;
    const primaryCapsule = panel.querySelector<HTMLElement>(
      '.theme-settings-color-panel__swatch-card[data-role="primary"]'
    )!;
    const fire = (h: number) => {
      hue.value = String(h);
      hue.dispatchEvent(new Event('input', { bubbles: true }));
    };

    hue.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    fire(10);
    const firstLocalHex = hexText.textContent;
    fire(20);
    // Chromium 的 range 可能在 pointerup 之前于手势中段派发 change，绝不能因此提前结束拖动会话
    hue.dispatchEvent(new Event('change', { bubbles: true }));
    fire(30);
    // 拖动中（包括中段 change 之后）不触发任何全局换色，本地 HEX 读数、Hero 横幅、预览色卡均已更新
    expect(onChange).not.toHaveBeenCalled();
    expect(hexText.textContent).not.toBe(firstLocalHex);
    expect(hexText.textContent).not.toBe('#0b57d0');
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 12 }));
    expect(onChange).not.toHaveBeenCalled();
    const stripBgDuringDrag = primaryCapsule.style.backgroundColor;
    expect(stripBgDuringDrag).toBeTruthy();

    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(hexText.textContent);

    // 松手后非指针 input（键盘步进）立即全局生效
    onChange.mockClear();
    fire(80);
    expect(onChange).toHaveBeenCalledTimes(1);

    // 新一轮拖动未松手就按 Esc 关闭：close 结算最后值；与上次相同不重复通知
    hue.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    fire(95);
    fire(110);
    const closeExpectedHex = hexText.textContent;
    panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(onChange).toHaveBeenLastCalledWith(closeExpectedHex);
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('角色色卡以 on* 前景色显示名称与 HEX，点击复制并短暂显示已复制后恢复', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const anchor = document.createElement('button');
    document.body.append(anchor);
    openColorPicker({
      title: '种子色',
      value: '#0b57d0',
      defaultValue: '#0b57d0',
      anchor,
      t: (key) => key,
      onChange: () => undefined,
    });

    const panel = document.querySelector<HTMLElement>('.theme-settings-color-panel')!;
    const cards = panel.querySelectorAll<HTMLButtonElement>('.theme-settings-color-panel__swatch-card');
    const first = cards[0]!;
    const hexSpan = first.querySelector<HTMLElement>('.theme-settings-color-panel__swatch-hex')!;
    expect(hexSpan.textContent).toBe('#4d5e8b');
    expect(first.getAttribute('aria-label')).toContain('#4d5e8b');
    // onPrimary #f9f8ff -> rgb(249, 248, 255)
    expect(first.style.color).toBe('rgb(249, 248, 255)');

    first.click();
    await Promise.resolve();
    expect(writeText).toHaveBeenCalledWith('#4d5e8b');
    expect(hexSpan.textContent).toBe('Copied');
    expect(first.dataset.copied).toBe('true');
    expect(first.getAttribute('aria-label')).toContain('Copied');
    vi.advanceTimersByTime(1050);
    expect(hexSpan.textContent).toBe('#4d5e8b');
    expect(first.dataset.copied).toBeUndefined();
    writeText.mockRejectedValueOnce(new Error('blocked'));
    first.click();
    await Promise.resolve();
    expect(first.dataset.copied).toBeUndefined();
    expect(first.getAttribute('aria-label')).toBe(`Primary #4d5e8b`);
  });

  it('色板预览按传入的 scheme 计算角色色', () => {
    const anchor = document.createElement('button');
    document.body.append(anchor);
    openColorPicker({
      title: '种子色',
      value: '#0b57d0',
      defaultValue: '#0b57d0',
      readScheme: () => ({ value: 'expressive' }),
      anchor,
      t: (key) => key,
      onChange: () => undefined,
    });
    const primary = document.querySelector<HTMLElement>(
      '.theme-settings-color-panel__swatch-card[data-role="primary"]'
    )!;
    expect(primary.title.endsWith('#3b5caa')).toBe(true);
  });

  it('方案并入浮层时只保留色相滑杆，风格切换与锁定逻辑在浮层内完成', () => {
    const anchor = document.createElement('button');
    document.body.append(anchor);
    const changes: string[] = [];
    const schemeChanges: string[] = [];
    let storedSeed = '#c85043';
    let scheme = 'gm3';
    openColorPicker({
      title: '种子色',
      value: '#0b57d0',
      defaultValue: '#0b57d0',
      anchor,
      t: (key) => key,
      readScheme: () => ({
        value: scheme,
        locked: scheme === 'gm3',
        lockedReason: scheme === 'gm3' ? '使用 Google 官方配色，无需设置种子色。' : undefined,
      }),
      schemePicker: {
        title: '配色风格',
        options: [
          { value: 'tonal-spot', label: '柔和', group: '跟随色相' },
          { value: 'expressive', label: '表现力', group: '跟随色相' },
          { value: 'gm3', label: 'Google 官方蓝', group: '预设' },
        ],
        onChange: (next) => {
          schemeChanges.push(next);
          scheme = next;
          pickerFor(anchor)!.sync(next === 'gm3' ? '#0b57d0' : storedSeed);
        },
      },
      onChange: (next) => {
        changes.push(next);
        storedSeed = next;
      },
    });

    const panel = document.querySelector<HTMLElement>('.theme-settings-color-panel')!;
    expect(Array.from(panel.children).map((child) => child.className)).toEqual([
      'theme-settings-color-panel__scheme-section',
      'theme-settings-color-panel__sliders',
      'theme-settings-color-panel__hero',
      'theme-settings-color-panel__swatch-row',
      'theme-settings-color-panel__actions',
    ]);
    const trigger = panel.querySelector<HTMLButtonElement>('.theme-settings-color-panel__select-trigger')!;
    expect(trigger.textContent).toContain('Google 官方蓝');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(panel.dataset.locked).toBe('true');
    expect(panel.querySelector('.theme-settings-color-panel__hint')?.textContent).toBe(
      '使用 Google 官方配色，无需设置种子色。'
    );
    expect(panel.querySelector<HTMLElement>('.theme-settings-color-panel__swatch-row')!.hidden).toBe(true);
    expect(panel.querySelector<HTMLElement>('.theme-settings-color-panel__sliders')!.hidden).toBe(true);
    expect(panel.querySelector<HTMLButtonElement>('.b3-button--text')!.disabled).toBe(true);
    expect(panel.querySelector('.theme-settings-color-panel__hero-label')?.textContent).toBe('Seed color');
    const sliders = panel.querySelectorAll<HTMLInputElement>('.b3-slider');
    expect(sliders).toHaveLength(1);

    trigger.click();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const menu = document.querySelector<HTMLElement>('.theme-settings-color-panel__menu')!;
    expect(menu).not.toBeNull();
    expect(menu.getAttribute('role')).toBe('listbox');
    expect(menu.style.getPropertyValue('--cp-menu-group-bg')).toBe('#f8fafd');
    expect(menu.style.getPropertyValue('--cp-menu-selected-bg')).toBe('#c4eed0');
    expect(menu.style.getPropertyValue('--cp-menu-selected-fg')).toBe('#072711');
    expect(
      Array.from(menu.querySelectorAll('.theme-settings-color-panel__menu-group-label')).map((el) => el.textContent)
    ).toEqual(['跟随色相', '预设']);
    // M3 Expressive DropdownMenuPopup：每个分组是独立卡片，未选中项 4dp 圆角、选中项 12dp 圆角，勾选槽在 leading。
    const groups = Array.from(menu.querySelectorAll<HTMLElement>('.theme-settings-color-panel__menu-group'));
    expect(groups.map((group) => getComputedStyle(group).borderRadius)).toEqual([
      '16px 16px 8px 8px',
      '8px 8px 16px 16px',
    ]);
    const options = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="option"]'));
    expect(options.map((option) => option.dataset.value)).toEqual(['tonal-spot', 'expressive', 'gm3']);
    expect(options.map((option) => getComputedStyle(option).borderRadius)).toEqual(['4px', '4px', '12px']);
    expect(
      options.every((option) => option.firstElementChild?.classList.contains('theme-settings-color-panel__menu-check'))
    ).toBe(true);
    expect(options[2]!.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(options[2]);

    const tonalOption = options[0]!;
    tonalOption.click();
    expect(schemeChanges).toEqual(['tonal-spot']);
    expect(changes).toEqual([]);
    expect(menu.isConnected).toBe(false);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.textContent).toContain('柔和');
    expect(panel.dataset.locked).toBe('false');
    expect(panel.querySelector('.theme-settings-color-panel__hint')!.classList.contains('fn__none')).toBe(true);
    expect(panel.querySelector<HTMLElement>('.theme-settings-color-panel__swatch-row')!.hidden).toBe(false);
    expect(panel.querySelector<HTMLElement>('.theme-settings-color-panel__sliders')!.hidden).toBe(false);
    expect(panel.querySelector('.theme-settings-color-panel__hero-hex')?.textContent).toBe('#c85043');
    expect(panel.querySelector('.theme-settings-color-panel__hero-label')?.textContent).toBe('Seed color');
    expect(panel.querySelector('.theme-settings-color-panel__hero-hue')).toBeNull();
    expect(panel.querySelector('.theme-settings-color-panel__slider-value')?.textContent).toMatch(/^\d+°$/);
    expect(panel.querySelector('.theme-settings-color-panel__hero')?.textContent).toBe('Seed color#c85043');

    // 只取色相：滑杆值规范化为固定彩度/明度的 hex，角色卡按该色相预览。
    const hue = sliders[0]!;
    hue.value = '120';
    hue.dispatchEvent(new Event('input', { bubbles: true }));
    expect(changes).toHaveLength(1);
    expect(changes.at(-1)).not.toBe('#c85043');
    expect(changes.at(-1)).toMatch(/^#[0-9a-f]{6}$/);
    expect(hue.parentElement?.getAttribute('aria-label')).toContain('120°');
    const hero = panel.querySelector<HTMLElement>('.theme-settings-color-panel__hero')!;
    expect(hero.style.color).not.toBe('rgb(0, 0, 0)');
    expect(hero.style.color).not.toBe('rgb(255, 255, 255)');

    // 白/黑/灰没有稳定色相，原生取色里选到近似灰时忽略，保持当前色相。
    const nativeColor = panel.querySelector<HTMLInputElement>('input[type=color]')!;
    const pickedBySlider = changes.at(-1)!;
    nativeColor.value = '#ffffff';
    nativeColor.dispatchEvent(new Event('input'));
    expect(changes).toHaveLength(1);
    expect(panel.querySelector('.theme-settings-color-panel__hero-hex')?.textContent).toBe(pickedBySlider);
    nativeColor.value = '#0057ff';
    nativeColor.dispatchEvent(new Event('input'));
    expect(changes).toHaveLength(2);
    expect(changes.at(-1)).toMatch(/^#[0-9a-f]{6}$/);
    const picked = changes.at(-1)!;

    // 切回锁定方案只写方案，不写种子色，且保留上次自定义值。
    trigger.click();
    document.querySelector<HTMLButtonElement>('.theme-settings-color-panel__menu [data-value="gm3"]')!.click();
    expect(schemeChanges).toEqual(['tonal-spot', 'gm3']);
    expect(changes).toHaveLength(2);
    expect(panel.dataset.locked).toBe('true');
    expect(trigger.textContent).toContain('Google 官方蓝');
    trigger.click();
    document.querySelector<HTMLButtonElement>('.theme-settings-color-panel__menu [data-value="expressive"]')!.click();
    expect(changes).toHaveLength(2);
    expect(panel.dataset.locked).toBe('false');
    expect(panel.querySelector('.theme-settings-color-panel__hero-hex')?.textContent).toBe(picked);
  });

  it('自建风格菜单支持方向键导航、Esc 关闭菜单并归还焦点，Enter 选中', () => {
    const anchor = document.createElement('button');
    document.body.append(anchor);
    const schemeChanges: string[] = [];
    openColorPicker({
      title: '种子色',
      value: '#0b57d0',
      defaultValue: '#0b57d0',
      anchor,
      t: (key) => key,
      onChange: () => undefined,
      readScheme: () => ({ value: schemeChanges.at(-1) ?? 'tonal-spot' }),
      schemePicker: {
        title: '配色风格',
        options: [
          { value: 'tonal-spot', label: '柔和', group: '跟随色相' },
          { value: 'expressive', label: '表现力', group: '跟随色相' },
          { value: 'gm3', label: 'Google 官方蓝', group: '预设' },
        ],
        onChange: (next) => {
          schemeChanges.push(next);
          pickerFor(anchor)!.sync('#0b57d0');
        },
      },
    });
    const panel = document.querySelector<HTMLElement>('.theme-settings-color-panel')!;
    const trigger = panel.querySelector<HTMLButtonElement>('.theme-settings-color-panel__select-trigger')!;
    const key = (target: Element, name: string, init: KeyboardEventInit = {}) =>
      target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init }));

    trigger.focus();
    key(trigger, 'ArrowDown');
    let menu = document.querySelector<HTMLElement>('.theme-settings-color-panel__menu')!;
    let items = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="option"]'));
    expect(document.activeElement).toBe(items[0]);
    key(document.activeElement!, 'ArrowDown');
    expect(document.activeElement).toBe(items[1]);
    key(document.activeElement!, 'End');
    expect(document.activeElement).toBe(items[2]);
    key(document.activeElement!, 'ArrowDown');
    expect(document.activeElement).toBe(items[0]);
    key(document.activeElement!, 'ArrowUp');
    expect(document.activeElement).toBe(items[2]);
    key(document.activeElement!, 'Home');
    expect(document.activeElement).toBe(items[0]);

    key(document.activeElement!, 'Escape');
    expect(document.querySelector('.theme-settings-color-panel__menu')).toBeNull();
    expect(document.querySelector('.theme-settings-color-panel')).toBe(panel);
    expect(document.activeElement).toBe(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    // Tab 关闭菜单并从触发按钮继续移交给下一个可用控件（现在是色相滑杆，再到原生取色 input）。
    trigger.click();
    expect(document.querySelector('.theme-settings-color-panel__menu')).not.toBeNull();
    key(document.activeElement!, 'Tab');
    expect(document.querySelector('.theme-settings-color-panel__menu')).toBeNull();
    expect(document.activeElement).toBe(panel.querySelector('.theme-settings-color-panel__sliders input[type=range]'));
    key(document.activeElement!, 'Tab');
    expect(document.activeElement).toBe(panel.querySelector('.theme-settings-color-panel__hero input[type=color]'));

    // 点击浮层内其它控件（不在触发按钮/菜单内）会先收起菜单但不关闭浮层。
    trigger.click();
    const card = panel.querySelector('.theme-settings-color-panel__swatch-card')!;
    card.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(document.querySelector('.theme-settings-color-panel__menu')).toBeNull();
    expect(document.querySelector('.theme-settings-color-panel')).toBe(panel);

    trigger.click();
    menu = document.querySelector<HTMLElement>('.theme-settings-color-panel__menu')!;
    items = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="option"]'));
    items[1]!.focus();
    key(items[1]!, 'Enter');
    expect(schemeChanges).toEqual(['expressive']);
    expect(document.activeElement).toBe(trigger);
    expect(trigger.textContent).toContain('表现力');
  });

  it('层级跟随宿主的递增计数，不能写死被之后打开的弹窗盖住', () => {
    const anchor = document.createElement('button');
    document.body.append(anchor);
    // 宿主每开一个弹窗取 ++siyuan.zIndex，计数会一路涨到写死的 30 以上。
    const siyuan = { zIndex: 41 };
    Object.defineProperty(window, 'siyuan', { value: siyuan, configurable: true, writable: true });

    openColorPicker({
      title: '种子色',
      value: '#0b57d0',
      defaultValue: '#0b57d0',
      anchor,
      t: (key) => key,
      onChange: () => {},
    });

    const panel = document.querySelector<HTMLElement>('.theme-settings-color-panel');
    expect(panel?.style.zIndex).toBe('42');
    // 计数同步推进，之后打开的弹窗才会排在本面板之上。
    expect(siyuan.zIndex).toBe(42);

    panel?.querySelector<HTMLElement>('.b3-button:not(.b3-button--text)')?.click();
  });
});

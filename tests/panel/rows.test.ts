import { describe, expect, it } from 'vitest';
import { createSettingRows } from '@/panel/rows';
import { allItems, parseThemeConfig } from '@/config/parse';
import { defaultValues } from '@/store';
import { loadConfig, wrap } from '../fixtures';

describe('createSettingRows', () => {
  const config = loadConfig();

  it('每条配置项生成一行控件', () => {
    const handle = createSettingRows({
      env: {},
      config,
      items: allItems(config),
      values: defaultValues(config),
      lang: 'zh-CN',
      t: (key) => key,
      onChange: () => undefined,
    });
    expect(handle.elements.length).toBe(allItems(config).length);
    expect(handle.elements.every((element) => element.classList.contains('config-item'))).toBe(true);
  });

  it('控件初值与变更回调正确', () => {
    const changes: Array<[string, unknown]> = [];
    const handle = createSettingRows({
      env: {},
      config,
      items: allItems(config),
      values: { ...defaultValues(config), density: 'compact', motion: false },
      lang: 'zh-CN',
      t: (key) => key,
      onChange: (id, value) => changes.push([id, value]),
    });

    const select = handle.elements[0].querySelector('select') as HTMLSelectElement;
    expect(select.value).toBe('compact');
    select.value = 'comfortable';
    select.dispatchEvent(new Event('change'));
    expect(changes).toContainEqual(['density', 'comfortable']);

    const toggle = handle.elements[1].querySelector('input') as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    toggle.checked = true;
    toggle.dispatchEvent(new Event('change'));
    expect(changes).toContainEqual(['motion', true]);
  });

  it('update 会同步 showWhen 的显隐', () => {
    const handle = createSettingRows({
      env: {},
      config,
      items: allItems(config),
      values: defaultValues(config),
      lang: 'zh-CN',
      t: (key) => key,
      onChange: () => undefined,
    });
    handle.update({ ...defaultValues(config), density: 'compact' });
    expect(handle.elements[2].classList.contains('fn__none')).toBe(false);
    handle.update({ ...defaultValues(config), density: 'comfortable' });
    expect(handle.elements[2].classList.contains('fn__none')).toBe(true);
  });

  it('disabledWhen 命中时行保留、控件禁用并显示原因', () => {
    const { config: cfg } = parseThemeConfig(
      wrap([
        {
          id: 'merge',
          type: 'switch',
          title: 'Merge',
          default: false,
          apply: { kind: 'attribute', name: 'data-merge' },
        },
        {
          id: 'style',
          type: 'select',
          title: 'Style',
          default: 'chrome',
          options: [{ value: 'chrome', label: 'Chrome' }],
          disabledWhen: { when: { merge: false }, reason: '需要开启融合' },
          apply: { kind: 'attribute', name: 'data-style' },
        },
      ])
    );
    const handle = createSettingRows({
      env: {},
      config: cfg!,
      items: allItems(cfg!),
      values: { merge: false },
      lang: 'zh-CN',
      t: (key) => key,
      onChange: () => undefined,
    });

    const row = handle.elements[1];
    const select = row.querySelector('select') as HTMLSelectElement;
    expect(row.classList.contains('fn__none')).toBe(false);
    expect(row.classList.contains('config-item--disabled')).toBe(true);
    expect(select.disabled).toBe(true);
    expect(row.textContent).toContain('需要开启融合');

    handle.update({ merge: true });
    expect(row.classList.contains('config-item--disabled')).toBe(false);
    expect(select.disabled).toBe(false);
    expect(row.textContent).not.toContain('需要开启融合');
  });
});

import { describe, expect, it } from 'vitest';
import { createSettingRows } from '@/panel/rows';
import { allItems } from '@/config/parse';
import { defaultValues } from '@/store';
import { loadConfig } from '../fixtures';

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
});

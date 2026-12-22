import { afterEach, describe, expect, it, vi } from 'vitest';
import { ENV_PLATFORM, ENV_THEME_MODE, ENV_TOOLBAR_MERGE, readEnv, watchEnv } from '@/env';

afterEach(() => {
  document.body.className = '';
  document.documentElement.removeAttribute('data-theme-mode');
  vi.restoreAllMocks();
});

describe('readEnv', () => {
  it('从 body 平台类读取 env.platform，未匹配时为空串', () => {
    expect(readEnv()[ENV_PLATFORM]).toBe('');
    document.body.className = 'frontend body--windows body--toolbar-hide';
    expect(readEnv()).toMatchObject({
      [ENV_TOOLBAR_MERGE]: true,
      [ENV_THEME_MODE]: 'light',
      [ENV_PLATFORM]: 'windows',
    });
    document.body.className = 'body--mac';
    expect(readEnv()[ENV_PLATFORM]).toBe('mac');
  });

  it('平台类变化时通知环境更新，停止监听后不再通知', async () => {
    document.body.className = 'body--windows';
    const onChange = vi.fn();
    const stop = watchEnv(onChange);
    document.body.classList.add('body--toolbar-hide');
    await Promise.resolve();
    expect(onChange).toHaveBeenCalledTimes(1);
    onChange.mockClear();
    document.body.classList.replace('body--windows', 'body--mac');
    await Promise.resolve();
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ [ENV_PLATFORM]: 'mac' }));
    stop();
    onChange.mockClear();
    document.body.classList.remove('body--mac');
    await Promise.resolve();
    expect(onChange).not.toHaveBeenCalled();
  });
});

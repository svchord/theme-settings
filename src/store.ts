import { itemIndex } from './config/items';
import type { Plugin } from 'siyuan';
import { isRecord } from './config/util';
import { withTimeout } from './timeout';
import { resolveValue } from './apply/values';
import type { SettingValues, ThemeConfig } from './config/types';

export const STORAGE_NAME = 'theme-settings';
export const BASE_NAMESPACE = '__base__';
export type Store = Record<string, SettingValues>;

/** 只读本次配置认识的键。配置文件缺失、损坏或临时降级都不能作为清理历史设置的依据。 */
export function themeValues(
  store: Store,
  theme: string | null,
  config: ThemeConfig | null,
  baseIds: ReadonlySet<string> = new Set()
): SettingValues {
  const values: SettingValues = Object.create(null);
  if (!config) return values;
  const shared = store[BASE_NAMESPACE] ?? {};
  const local = (theme && store[theme]) || {};
  for (const item of itemIndex(config).items) {
    values[item.id] = resolveValue(item, baseIds.has(item.id) ? shared : local);
  }
  return values;
}

export function loadStore(plugin: Plugin): Promise<Store> {
  // loadData 在读失败和文件不存在时都会返回缓存，无法据此安全地合并写入。
  return withTimeout(async (signal) => {
    const response = await fetch('/api/file/getFile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: '/data/storage/petal/' + plugin.name + '/' + STORAGE_NAME }),
      signal,
    });
    if (response.status === 202 && (await response.json())?.code === 404) return {};
    if (response.status !== 200) throw new Error('HTTP ' + response.status);
    const raw: unknown = await response.json();
    if (!isRecord(raw) || !Object.values(raw).every(isRecord)) throw new Error('设置文件格式无效');
    return raw as Store;
  }, '存储请求超时');
}

const WRITE_KEY = 'theme-settings:store';

// 非安全上下文可能没有 Web Locks。用短期占用标记避开其他同源窗口，读盘后再次核对归属。
// 标记不含设置值。跨来源或长期挂起的窗口仍需宿主提供原子合并才能严格保证一致性。
export async function withStoreLock(save: (ownsLock: () => boolean) => Promise<void>): Promise<void> {
  if (navigator.locks) return navigator.locks.request(WRITE_KEY, () => save(() => true));
  const deadline = Date.now() + 5000;
  while (Number(localStorage.getItem(WRITE_KEY)?.split(':')[0]) > Date.now()) {
    if (Date.now() >= deadline) throw new Error('其他窗口正在保存设置。');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  const token = `${Date.now() + 60_000}:${Math.random()}`;
  const ownsLock = () => localStorage.getItem(WRITE_KEY) === token;
  localStorage.setItem(WRITE_KEY, token);
  try {
    await save(ownsLock);
  } finally {
    if (ownsLock()) localStorage.removeItem(WRITE_KEY);
  }
}

export async function saveStore(plugin: Plugin, store: Store): Promise<void> {
  // saveData 不支持取消。等真实写入结束后才能释放跨窗口锁。
  const result = await plugin.saveData(STORAGE_NAME, store);
  if (result?.code !== 0) throw new Error(result?.msg || '保存失败，错误码 ' + result?.code);
}

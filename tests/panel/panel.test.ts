import { describe, expect, it } from 'vitest';
import { withoutEmptyGroups } from '@/panel/tabs';
import type { PanelTab } from '@/panel/panel';

const item = document.createElement('div');

function tab(id: string, groups: Array<{ id: string; items: HTMLElement[] }>): PanelTab {
  return { id, title: id, groups: groups.map((group) => ({ ...group, title: group.id })) };
}

describe('withoutEmptyGroups', () => {
  it('过滤空组，组全空的 tab 整个丢弃', () => {
    const result = withoutEmptyGroups([
      tab('general', [
        { id: 'a', items: [item] },
        { id: 'b', items: [] },
      ]),
      tab('empty', [{ id: 'c', items: [] }]),
    ]);
    expect(result.map((t) => t.id)).toEqual(['general']);
    expect(result[0]?.groups.map((group) => group.id)).toEqual(['a']);
  });

  it('全部为空时保留原样，面板不至于空白', () => {
    const input = [tab('general', [{ id: 'a', items: [] }])];
    expect(withoutEmptyGroups(input)).toBe(input);
  });
});

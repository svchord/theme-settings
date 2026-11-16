import { parseThemeConfig } from '@/config/parse';
import type { ThemeConfig } from '@/config/types';

export const ITEMS = [
  {
    id: 'density',
    type: 'select',
    title: 'Density',
    default: 'comfortable',
    options: [
      { value: 'comfortable', label: 'Comfortable' },
      { value: 'compact', label: 'Compact' },
      { value: 'spacious', label: 'Spacious' },
    ],
    apply: { kind: 'attribute', name: 'data-theme-density' },
  },
  {
    id: 'motion',
    type: 'switch',
    title: 'Motion',
    default: true,
    apply: { kind: 'attribute', name: 'data-theme-motion', on: 'on', off: 'off' },
  },
  {
    id: 'compact-radius',
    type: 'select',
    title: 'Radius',
    default: 'medium',
    showWhen: { density: 'compact' },
    options: [
      { value: 'medium', label: 'Medium' },
      { value: 'large', label: 'Large' },
    ],
    apply: { kind: 'variable', name: '--theme-radius' },
  },
  {
    id: 'accent',
    type: 'switch',
    title: 'Accent',
    default: false,
    showWhen: { density: ['compact', 'comfortable'] },
    apply: { kind: 'class', name: 'theme-accent' },
  },
];

export const wrap = (items: unknown[], groups?: unknown[]) => ({
  tabs: [{ id: 'main', title: 'Main', groups: groups ?? [{ items }] }],
});

export function loadConfig(): ThemeConfig {
  const { config } = parseThemeConfig(wrap(ITEMS));
  if (!config) throw new Error('fixture 解析失败');
  return config;
}

import { wrap } from '../fixtures';

// 只保留插件与主题之间需要联动的设置，CI 无需检出配套主题。
const when = { colorScheme: 'gm3' };
const baselineWhen = { colorScheme: 'baseline' };
const style = { style: 'm3' };
const windows = { ...style, 'env.platform': 'windows' };
const group = '$colorScheme.groupFollowHue';
export const themeFixture = {
  ...wrap(
    [],
    [
      {
        id: 'color',
        items: [
          {
            id: 'seed',
            type: 'color',
            title: 'Seed',
            default: '#0b57d0',
            showWhen: style,
            disabledWhen: [
              { when, reason: '$seed.gm3Reason' },
              { when: baselineWhen, reason: '$seed.baselineReason' },
            ],
            force: [
              { when, value: '#0b57d0' },
              { when: baselineWhen, value: '#6750a4' },
            ],
            apply: { kind: 'palette', generator: 'm3', schemeFrom: 'colorScheme' },
          },
          {
            id: 'colorScheme',
            type: 'select',
            title: '$colorScheme.title',
            default: 'gm3',
            showWhen: style,
            options: [
              { value: 'gm3', label: '$colorScheme.gm3', group: '$colorScheme.groupPreset' },
              { value: 'baseline', label: '$colorScheme.baseline', group: '$colorScheme.groupPreset' },
              { value: 'tonal-spot', label: '$colorScheme.tonalSpot', group },
              ...['expressive', 'vibrant', 'neutral'].map((value) => ({ value, group })),
            ],
          },
        ],
      },
      {
        items: [
          {
            id: 'style',
            title: 'Style',
            type: 'select',
            default: 'm3',
            options: [{ value: 'm3' }, { value: 'fluent' }],
          },
          { id: 'sideMerge', title: 'Merge', type: 'switch', default: true },
          { id: 'topbarLogo', title: 'Logo', type: 'switch', default: false, showWhen: windows },
          {
            id: 'scrollHide',
            title: 'Scroll',
            type: 'switch',
            default: true,
            apply: { kind: 'attribute', name: 'data-test-hide' },
          },
        ],
      },
    ]
  ),
  features: [
    { id: 'layout-corners', when: { ...style, sideMerge: true } },
    { id: 'topbar-logo', when: { ...windows, topbarLogo: true } },
    { id: 'scroll-capsule', options: { hoverAttribute: 'data-test-hide' } },
  ],
};
export const fixtureTexts = {
  'colorScheme.title': { 'zh-CN': '配色风格' },
  'colorScheme.gm3': { 'zh-CN': '默认 GM3' },
  'colorScheme.baseline': { 'zh-CN': 'Material 3 基线紫' },
  'colorScheme.groupPreset': { 'zh-CN': '内置配色' },
  'colorScheme.groupFollowHue': { 'zh-CN': '动态配色' },
  'colorScheme.tonalSpot': { 'zh-CN': '柔和' },
  'seed.gm3Reason': { 'zh-CN': '内置配色使用固定主色' },
  'seed.baselineReason': { 'zh-CN': '基线配色使用固定主色' },
};

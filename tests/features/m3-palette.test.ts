import { describe, expect, it } from 'vitest';
import { m3PaletteCss, m3RoleCss } from '@/features/m3-palette';

describe('m3RoleCss', () => {
  it.each([
    ['tonal-spot', '#4d5e8b', '#121318'],
    ['expressive', '#3b5caa', '#0d1323'],
    ['vibrant', '#0053cc', '#080e38'],
    ['neutral', '#5c5e67', '#131314'],
    ['fidelity', '#0041a2', '#191b23'],
    ['monochrome', '#000000', '#1b1b1b'],
  ])('%s 按明暗和方案分别计算角色', (variant, primary, low) => {
    const light = m3RoleCss('#0b57d0', variant, false);
    const dark = m3RoleCss('#0B57D0', variant, true);
    expect(light).toContain('--md-sys-color-primary: ' + primary + ';');
    expect(dark).toContain('--md-sys-color-surface-container-low: ' + low + ';');
    expect(m3RoleCss('#0B57D0', variant, false)).toBe(light);
    for (const css of [light, dark]) {
      expect(css.match(/--md-sys-color-[a-z-]+: #[0-9a-f]{6};/g)).toHaveLength(48);
    }
  });

  it('单色的主色和表面不受种子色相影响', () => {
    for (const dark of [false, true]) {
      expect(m3RoleCss('#0b57d0', 'monochrome', dark)).toBe(m3RoleCss('#410606', 'monochrome', dark));
    }
  });

  it('旧版自动方案的自定义种子使用 Tonal Spot', () => {
    expect(m3RoleCss('#410606', 'auto', false)).toBe(m3RoleCss('#410606', 'tonal-spot', false));
  });
});

describe('m3PaletteCss', () => {
  it('同一色值不区分大小写，默认调色板包含 6 族各 24 级', () => {
    const css = m3PaletteCss('#1a73e8');
    expect(m3PaletteCss('#1A73E8')).toBe(css);
    expect(css.match(/--md-ref-palette-/g)).toHaveLength(144);
    expect(m3PaletteCss('#1a73e8', [40]).match(/--md-ref-palette-/g)).toHaveLength(6);
    expect(css).toContain('--md-ref-palette-primary40: #005bc0;');
    expect(css).toContain('--md-ref-palette-primary50: #1b73e8;');
    expect(css).toContain('--md-ref-palette-neutral98: #f9f9ff;');
  });

  it('换种子会改变主色，且 error 色族不随种子变化', () => {
    const a = m3PaletteCss('#1a73e8');
    const b = m3PaletteCss('#6750a4');
    expect(a).not.toBe(b);
    expect(b).toContain('--md-ref-palette-primary40: #6750a4;');
    expect(a).toContain('--md-ref-palette-error40: #ba1a1a;');
    expect(b).toContain('--md-ref-palette-error40: #ba1a1a;');
  });
});

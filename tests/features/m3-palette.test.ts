import { describe, expect, it } from 'vitest';
import { m3PaletteCss, m3RoleCss, m3SchemeRoles, onSeedTextColor } from '@/features/m3-palette';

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

  it('m3SchemeRoles 与实际注入的角色 CSS 同源', () => {
    for (const [variant, dark] of [
      ['tonal-spot', false],
      ['expressive', false],
      ['vibrant', true],
    ] as const) {
      const roles = m3SchemeRoles('#0b57d0', variant, dark);
      const css = m3RoleCss('#0b57d0', variant, dark);
      for (const [role, hex] of Object.entries(roles)) {
        const kebab = role.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase());
        expect(css).toContain(`--md-sys-color-${kebab}: ${hex};`);
      }
    }
    expect(m3SchemeRoles('#0b57d0', undefined, false)).toEqual(m3SchemeRoles('#0b57d0', 'tonal-spot', false));
  });
});

describe('onSeedTextColor', () => {
  it('深种子用浅色文字、浅黄种子用深色文字且对比度达标', () => {
    const ratio = (a: string, b: string) => {
      const lum = (hex: string) => {
        const n = parseInt(hex.slice(1), 16);
        const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
      };
      const l1 = lum(a),
        l2 = lum(b);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };
    for (const [seed, minFg] of [
      ['#0b57d0', 200],
      ['#f9a825', 0],
    ] as const) {
      const fg = onSeedTextColor(seed);
      if (minFg > 0) expect(parseInt(fg.slice(1, 3), 16)).toBeGreaterThan(200);
      else expect(parseInt(fg.slice(1, 3), 16)).toBeLessThan(100);
      expect(ratio(seed, fg)).toBeGreaterThanOrEqual(4.5);
    }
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

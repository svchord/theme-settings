import { describe, expect, it } from 'vitest';
import { Hct, hexFromArgb } from '@material/material-color-utilities';
import { m3PaletteCss, m3RoleCss, m3SchemeRoles, onSeedTextColor } from '@/features/m3-palette';

describe('m3RoleCss', () => {
  it.each([
    ['tonal-spot', '#4d5e8b', '#121318'],
    ['expressive', '#3b5caa', '#0d1323'],
    ['vibrant', '#0053cc', '#080e38'],
    ['neutral', '#5c5e67', '#131314'],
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

  it('baseline 使用 Figma M3 集合的静态基线角色，不随种子和变体映射变化', () => {
    const light = m3RoleCss('#000000', 'baseline', false);
    const dark = m3RoleCss('#ffffff', 'baseline', true);
    expect(m3RoleCss('#6750a4', 'baseline', false)).toBe(light);
    for (const css of [light, dark]) {
      expect(css.match(/--md-sys-color-[a-z-]+: #[0-9a-f]{6};/g)).toHaveLength(48);
      expect(css).not.toContain('surface-tint');
    }
    expect(light).toContain('--md-sys-color-primary: #6750a4;');
    expect(light).toContain('--md-sys-color-on-primary-container: #4f378a;');
    expect(light).toContain('--md-sys-color-surface-container-low: #f7f2fa;');
    expect(light).toContain('--md-sys-color-surface-container-highest: #e6e0e9;');
    expect(dark).toContain('--md-sys-color-primary: #d0bcff;');
    expect(dark).toContain('--md-sys-color-surface-container-low: #1d1b20;');
    expect(dark).toContain('--md-sys-color-surface-container-highest: #36343b;');
    expect(m3SchemeRoles('#000000', 'baseline', false)).toEqual({
      primary: '#6750a4',
      onPrimary: '#ffffff',
      secondary: '#625b71',
      onSecondary: '#ffffff',
      tertiary: '#7d5260',
      onTertiary: '#ffffff',
      surfaceContainerLow: '#f7f2fa',
      tertiaryContainer: '#ffd8e4',
      onTertiaryContainer: '#633b48',
    });
    expect(m3SchemeRoles('#ffffff', 'baseline', true)).toEqual({
      primary: '#d0bcff',
      onPrimary: '#381e72',
      secondary: '#ccc2dc',
      onSecondary: '#332d41',
      tertiary: '#efb8c8',
      onTertiary: '#492532',
      surfaceContainerLow: '#1d1b20',
      tertiaryContainer: '#633b48',
      onTertiaryContainer: '#ffd8e4',
    });
  });

  it('gm3 预览使用静态基线角色，不受种子影响', () => {
    expect(m3SchemeRoles('#000000', 'gm3', false)).toMatchObject({
      primary: '#0b57d0',
      surfaceContainerLow: '#f8fafd',
      tertiaryContainer: '#c4eed0',
      onTertiaryContainer: '#072711',
    });
    expect(m3SchemeRoles('#ffffff', 'gm3', true)).toMatchObject({
      primary: '#a8c7fa',
      surfaceContainerLow: '#1b1b1b',
      tertiaryContainer: '#0f5223',
      onTertiaryContainer: '#c4eed0',
    });
  });
});

describe('onSeedTextColor', () => {
  it('深浅种子和滑杆实际生成的 360 个色相均满足小字对比度', () => {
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
    for (let hue = 0; hue < 360; hue++) {
      const seed = hexFromArgb(Hct.from(hue, 60, 45).toInt());
      const fg = onSeedTextColor(seed);
      expect(fg, seed).not.toBe('#000000');
      expect(fg, seed).not.toBe('#ffffff');
      expect(ratio(seed, fg), seed).toBeGreaterThanOrEqual(4.5);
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

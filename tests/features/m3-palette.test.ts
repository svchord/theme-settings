import { describe, expect, it } from 'vitest';
import { m3PaletteCss } from '@/features/m3-palette';

describe('m3PaletteCss', () => {
  it('固定种子的 MCU 生成值保持稳定', () => {
    const css = m3PaletteCss('#1a73e8');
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

  it('6 个色族 × 24 档 = 144 条声明', () => {
    expect((m3PaletteCss('#6750a4').match(/--md-ref-palette-/g) || []).length).toBe(144);
  });

  it('相同种子命中缓存，输出字符串相同', () => {
    expect(m3PaletteCss('#6750a4')).toBe(m3PaletteCss('#6750a4'));
    expect(m3PaletteCss('#6750A4')).toBe(m3PaletteCss('#6750a4'));
  });
});

import { describe, expect, it } from 'vitest';
import { m3PaletteCss } from '@/features/m3-palette';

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

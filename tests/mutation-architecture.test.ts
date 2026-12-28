import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const rootDir = join(import.meta.dirname, '..');
const srcDir = join(rootDir, 'src');

describe('DOM Mutation 统一入口守卫', () => {
  it('src 下只有 src/dom-mutation.ts 直接创建原生 MutationObserver', () => {
    const files = readdirSync(srcDir, { recursive: true, encoding: 'utf8' })
      .filter((entry) => entry.endsWith('.ts'))
      .map((entry) => join(srcDir, entry));
    expect(files.length).toBeGreaterThan(10);

    const pattern = /new\s+MutationObserver\s*\(/;
    const violators = files
      .filter((file) => relative(srcDir, file) !== 'dom-mutation.ts')
      .filter((file) => pattern.test(readFileSync(file, 'utf8')))
      .map((file) => relative(rootDir, file).replaceAll('\\', '/'));

    expect(violators).toEqual([]);
    expect(readFileSync(join(srcDir, 'dom-mutation.ts'), 'utf8')).toMatch(pattern);
  });
});

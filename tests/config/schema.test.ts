import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { baseConfig } from '@/config/merge';
import { themeFeatures } from '@/features/registry';

const schemaPath = resolve(process.cwd(), 'public/schema/theme-setting.schema.json');

type Schema = {
  definitions: {
    feature: {
      properties: { id: { enum: string[] } };
      additionalProperties: boolean;
    };
  };
};

const schema = JSON.parse(readFileSync(schemaPath, 'utf8')) as Schema;

describe('theme-setting schema', () => {
  /**
   * schema 是插件对外公布的配置契约，feature 枚举必须和注册表一致。
   * 这条断言防的是「加了 feature 忘了改 schema」——主题作者会在编辑器里
   * 看到合法 id 被标红，而插件其实是支持的。
   */
  it('feature 枚举与注册表完全一致', () => {
    const declared = [...schema.definitions.feature.properties.id.enum].sort();
    const registered = [...themeFeatures.keys()].sort();
    expect(declared).toEqual(registered);
  });

  it('内置 feature 都在 schema 里', () => {
    const declared = new Set(schema.definitions.feature.properties.id.enum);
    for (const feature of baseConfig.features ?? []) {
      expect(declared.has(feature.id), `内置 feature "${feature.id}" 未出现在 schema 枚举中`).toBe(true);
    }
  });

  it('feature 对象不允许未知字段', () => {
    expect(schema.definitions.feature.additionalProperties).toBe(false);
  });
});

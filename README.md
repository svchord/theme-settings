# theme-settings

思源（SiYuan）插件：读取**当前主题目录**下的 `theme-setting.json`，在插件自己的设置面板里渲染配置项，把选择写到 `<html>` 并记住。

插件不内置任何主题专属开关：换主题就换一套配置。配置格式见 [docs/theme-setting.md](docs/theme-setting.md)。

## 工作方式

1. 从 `#themeStyle` 的 href 取当前主题目录名，读 `/appearance/themes/<name>/theme-setting.json`。
2. 按配置渲染 `Setting.addItem` 行（开关 / 下拉），支持分组标题、`showWhen` 依赖显隐、文案 i18n。
3. 选择按主题名分桶存进插件数据；值等于默认值时**移除属性**而不是写成默认值。
4. 换主题时清掉上一套主题写的属性/类名/变量，再应用新主题的值。

## 持久化

插件数据文件 `/data/storage/petal/theme-settings/theme-settings`：

```json
{ "version": 1, "themes": { "My Theme": { "density": "compact" } } }
```

一个主题一个桶，键为配置项 id。改动 200ms 防抖写入，卸载前 flush；读取时丢弃未知 id 与非法取值，并裁掉主题改版后已删除的旧键。

## 文案国际化

`title` / `description` / 选项 `label` 都可以写成 i18n 对象（与 `theme.json` 的 `displayName` 同形）：

```json
{ "default": "Input style", "zh-CN": "输入框风格" }
```

解析顺序：当前界面语言 → 主语言 → `default` → 第一个非空值。

## 入口

| 端     | 路径                                                          |
| ------ | ------------------------------------------------------------- |
| 桌面   | 顶栏「插件」面板 → 主题设置；或 集市 → 插件 → 主题设置 → 设置 |
| 移动端 | 更多 → 插件 → 主题设置                                        |
| 通用   | 命令面板「打开主题设置」                                      |

## 开发

```bash
pnpm install
pnpm dev      # vite build --watch，产物链接到思源插件目录并自动激活
pnpm build    # type-check + 生产构建，产出 package.zip
pnpm check    # format + lint + type-check + test
```

## 结构

```
src/
  index.ts          插件入口：读配置、建 Setting、监听主题切换
  theme-config.ts   theme-setting.json 的形状、校验、i18n 文案解析
  apply.ts          值 → <html> 属性 / 类名 / CSS 变量
  setting-items.ts  配置 → Setting.addItem 的 item（含分组标题与依赖显隐）
  settings.ts       按主题分桶的存储、清洗与裁剪
docs/theme-setting.md  配置格式说明
```

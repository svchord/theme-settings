# theme-setting.json

主题根目录下（与 `theme.json`、`theme.css` 同级）放一个 `theme-setting.json`，插件就会在「主题设置」面板里按它渲染配置项。没有这个文件时面板显示提示，不会报错。

插件只认这一个文件，不内置任何主题专属开关——换主题就换一套配置。

## 最小示例

```json
{
  "items": [
    {
      "id": "density",
      "type": "select",
      "title": { "default": "Density", "zh-CN": "密度" },
      "default": "comfortable",
      "options": [
        { "value": "comfortable", "label": { "default": "Comfortable", "zh-CN": "舒适" } },
        { "value": "compact", "label": { "default": "Compact", "zh-CN": "紧凑" } }
      ],
      "apply": { "kind": "attribute", "name": "data-theme-density" }
    },
    {
      "id": "dense-spacing",
      "type": "switch",
      "title": { "default": "Dense spacing", "zh-CN": "紧凑间距" },
      "default": false,
      "showWhen": { "density": "compact" },
      "apply": { "kind": "attribute", "name": "data-theme-dense-spacing", "on": "on", "off": "off" }
    }
  ]
}
```

## 顶层

| 字段    | 必填 | 说明                             |
| ------- | ---- | -------------------------------- |
| `title` | 否   | 保留字段                         |
| `tabs`  | 是   | 页签数组，顺序即设置面板侧栏顺序 |

## 页签与分组

`tabs` 决定设置面板左侧的页签；每个页签内的 `groups` 决定内容区的分组卡片
（对应宿主的 `.config-group`：一个标题 + 一组配置行）。

```json
{
  "tabs": [
    {
      "id": "style",
      "title": "$tab.style",
      "icon": "iconTheme",
      "groups": [
        { "id": "appearance", "title": "$group.appearance", "items": [ ... ] }
      ]
    }
  ]
}
```

| 字段            | 必填 | 说明                                           |
| --------------- | ---- | ---------------------------------------------- |
| `tabs[].id`     | 是   | 页签标识，只允许字母、数字、`-`、`_`；全局唯一 |
| `tabs[].title`  | 是   | 页签文案                                       |
| `tabs[].icon`   | 否   | 思源图标 id（如 `iconTheme`），缺省调色板      |
| `tabs[].groups` | 是   | 分组成员                                       |

| 字段             | 必填 | 说明                                  |
| ---------------- | ---- | ------------------------------------- |
| `groups[].id`    | 否   | 分组标识，写到 `data-config-group-id` |
| `groups[].title` | 否   | 分组标题；不写则无标题行              |
| `groups[].items` | 是   | 该分组的配置项                        |

## 配置项

| 字段                  | 必填        | 说明                                                                |
| --------------------- | ----------- | ------------------------------------------------------------------- |
| `items[].id`          | 是          | 存储键，只允许字母、数字、`-`、`_`；同一文件内唯一                  |
| `items[].type`        | 是          | `switch`（开关）、`select`（下拉）或 `color`（颜色）                |
| `items[].title`       | 是          | 显示名                                                              |
| `items[].description` | 否          | 说明文字                                                            |
| `items[].default`     | 是          | switch 为布尔；select 为选项值（不在 options 里会回退第一个并告警） |
| `items[].options`     | select 必填 | `[{ "value": "...", "label": "..." }]`                              |
| `items[].apply`       | 是          | 见下                                                                |
| `items[].showWhen`    | 否          | 依赖，见下                                                          |

## 种子色生成调色板

`type: "color"` 配 `apply.kind: "palette"`，用一颗种子色生成整套 M3 调色板。控件是原生 `input[type=color]`，点开即系统取色器：

```json
{
  "id": "seed",
  "type": "color",
  "title": "种子色",
  "default": "#1a73e8",
  "apply": { "kind": "palette", "generator": "m3" }
}
```

插件只覆盖 `--md-ref-palette-<family><tone>`（6 个动态色族 × 24 档），主题的
`--rc-color-*` 通过 `var()` 自动跟随，因此不需要重算 48 个颜色角色，也不必分别写亮暗两份——
调色板与明暗无关（见主题侧 `docs/architecture.md` §6.3）。

`tones` 可选，缺省用插件内置的 M3 标准档位集合（0–100 的并集，含 neutral 用到的
4/6/12/17/22/24/87/92/94/96）。

约定同其它类型：**取值等于 `default` 时什么都不注入**，主题自身的内置调色板生效。
所以 `default` 应当填与主题内置色板相同的种子色，改回默认等于零成本。

## 文案国际化

文案有两种组织方式，可以混用：

**1. 内联**（少量文案时简单）

```json
"title": "密度"
"title": { "default": "Density", "zh-CN": "密度" }
```

**2. 外置文案表**（推荐，结构文件保持干净）

同目录放一个 `theme-setting.i18n.json`，配置里用 `$key` 引用：

```json
// theme-setting.json
{ "title": "$density.title" }

// theme-setting.i18n.json
{ "density.title": { "default": "Density", "zh-CN": "密度" } }
```

`# theme-setting.json

主题根目录下（与 `theme.json`、`theme.css` 同级）放一个 `theme-setting.json`，插件就会在「主题设置」面板里按它渲染配置项。没有这个文件时面板显示提示，不会报错。

插件只认这一个文件，不内置任何主题专属开关——换主题就换一套配置。

## 最小示例

```json
{
  "groups": [
    {
      "title": { "default": "Appearance", "zh-CN": "外观" },
      "items": [
        {
          "id": "density",
          "type": "select",
          "title": { "default": "Density", "zh-CN": "密度" },
          "default": "comfortable",
          "options": [
            { "value": "comfortable", "label": { "default": "Comfortable", "zh-CN": "舒适" } },
            { "value": "compact", "label": { "default": "Compact", "zh-CN": "紧凑" } }
          ],
          "apply": { "kind": "attribute", "name": "data-theme-density" }
        },
        {
          "id": "dense-spacing",
          "type": "switch",
          "title": { "default": "Dense spacing", "zh-CN": "紧凑间距" },
          "default": false,
          "showWhen": { "density": "compact" },
          "apply": { "kind": "attribute", "name": "data-theme-dense-spacing", "on": "on", "off": "off" }
        }
      ]
    }
  ]
}
```

## 顶层

| 字段     | 必填 | 说明                                                   |
| -------- | ---- | ------------------------------------------------------ |
| `title`  | 否   | 保留字段；面板标题用对话框标题，不再重复显示主题名     |
| `groups` | 是   | 分组数组；也接受顶层的 `items`（等价于单个无标题分组） |

## 分组与配置项

| 字段                  | 必填        | 说明                                                                |
| --------------------- | ----------- | ------------------------------------------------------------------- |
| `groups[].title`      | 否          | 分组小标题；给了就渲染成独立行                                      |
| `groups[].items`      | 是          | 配置项数组                                                          |
| `items[].id`          | 是          | 存储键，只允许字母、数字、`-`、`_`；同一文件内唯一                  |
| `items[].type`        | 是          | `switch`（开关）或 `select`（下拉）                                 |
| `items[].title`       | 是          | 显示名                                                              |
| `items[].description` | 否          | 说明文字                                                            |
| `items[].default`     | 是          | switch 为布尔；select 为选项值（不在 options 里会回退第一个并告警） |
| `items[].options`     | select 必填 | `[{ "value": "...", "label": "..." }]`                              |
| `items[].apply`       | 是          | 见下                                                                |
| `items[].showWhen`    | 否          | 依赖，见下                                                          |

前缀是必需的：没有它，字面量 `"密度"` 会被当成去文案表里查 `密度`。

文案表是可选的，没有这个文件时按内联字面量渲染。`$key` 在表里查不到时原样显示 key，方便主题作者发现漏配。

解析顺序：**当前界面语言 → 主语言（`zh-TW` → `zh`）→ `default` → 第一个非空值**。缺 `default` 时解析阶段用第一个值补上（思源按 `default` 回退，缺了会显示空白）。

## apply：写到哪

| kind        | 作用                | switch 的取值                              | select 的取值 |
| ----------- | ------------------- | ------------------------------------------ | ------------- |
| `attribute` | 写 `<html>` 属性    | `on` / `off` 字段（缺省 `"on"` / `"off"`） | 选中值        |
| `class`     | 切 `<html>` 的类名  | 打开时加类，关闭时移除；默认关             | 不支持        |
| `variable`  | 注入 CSS 自定义属性 | 必须同时写 `on` / `off`                    | 选中值        |

重要：**值等于 `default` 时什么都不写**（属性移除、类名移除、变量不声明）。主题的默认分支若写成 `:root:not([data-theme-x])`，再写 `data-theme-x="默认值"` 会让默认样式整段失效，所以默认值必须靠「不写」来表达。

`variable` 走注入的 `<style>`（选择器 `:root:root`），不写内联样式：内联变量优先级最高，会在切明暗时压住主题自己的 token。

## showWhen：依赖另一个选项

键是别的配置项 `id`，值是期望取值；数组表示命中其一；多个键之间是 AND。

```json
{
  "id": "dense-spacing",
  "type": "switch",
  "title": "Dense spacing",
  "default": false,
  "showWhen": { "density": "compact" },
  "apply": { "kind": "attribute", "name": "data-theme-dense-spacing", "on": "on", "off": "off" }
}
```

被依赖项不可见时，它自己的值也不会写入 DOM。依赖的 id 不存在时该项恒不可见（宁可藏起来，也不要让配置错误变成可见的空开关）。

## 校验行为

坏项跳过、好项保留：id 非法、type 未知、缺 options、apply 非法等都只产生 warning，面板照常打开；完全解析不出可用项时才显示空状态。警告数量显示在面板首行。

## 持久化

插件数据存在 `/data/storage/petal/theme-settings/theme-settings`，一个 JSON 文件：

```json
{
  "themes": {
    "My Theme": { "density": "compact", "dense-spacing": true },
    "Another Theme": { "accent": "blue" }
  }
}
```

- **一个主题的所有设置**＝`themes[主题名]` 这一个对象，键是配置项的 `id`。默认值也写入（写默认值和「没写过」等价，读取时都回退 `default`）。
- **多个主题**＝`themes` 下按主题名分桶，互不影响。切主题只应用对应桶的值，并先清掉上一套主题写的属性/类名/变量。
- **主题名取主题目录名**（`#themeStyle` href 里 `/appearance/themes/<name>/theme.css` 的 `<name>`），不是清单里的 `displayName`。改主题目录名等于换了一套主题，旧值不会跟过去。
- **写入时机**：改动后 200ms 防抖落盘；插件卸载前强制 flush，停在被卸载瞬间的改动不会丢。
- **读取清洗**：只保留配置里存在、且取值合法的键；主题改版删掉的旧键在下次加载时裁掉并回写。
- 整份文件一次写入，换主题不会误删其他主题的桶；多窗口同时改不同主题时，后写者覆盖前者（插件数据没有逐键合并能力）。

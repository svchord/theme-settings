# AGENTS.md

## 依赖

`siyuan-devtools`（`../siyuan-devtools`）和 `vite-plugin-siyuan`（`../vite-plugin-siyuan`）通过 `link:` 指向本地仓库。开发中碰到问题直接去这两个本地项目改源码，不要在本仓库里绕开。改完执行 `pnpm build`，否则链接到的还是旧的 `dist`。

## 提交

- `package.json` 和 `pnpm-lock.yaml` 里的 `link:` 改动禁止提交，留在工作区。
- 用户没有明确说"提交"时，改完只汇报结果，不要 `git commit`；等用户确认后再提交。

## 代码

- 注释只保留解释「为什么这么做」的必要说明（约束、陷阱、外部契约）。不要复述代码在做什么，不要写段落式设计文档，设计文档在 `docs/`。
- 用最简单的方式实现：能靠宿主已有的结构就不要自己造组件。
- 插件不认识任何具体主题开关：所有配置来自主题的 `theme-setting.json`，新增开关是改主题文件，不是改插件。

## 设置面板

- 用官方的 `Plugin.setting` + `Setting.addItem` 渲染面板，控件用宿主原生结构。
- `addItem` 用 `createActionElement` 而不是 `actionElement`：`Setting.open()` 每次打开都会重新调用它，面板才能读到最新值。
- 控件只用宿主的 `b3-switch` / `b3-select`，分组标题用宿主的 `config-title`，不要自己画控件或写插件 CSS。
- `addItem` 的 title/description 走 innerHTML，主题文件里的文本必须先过 `escapeHtml`。

## 样式验证

- 改面板结构后必须用 `siyuan-devtools` 读取实际渲染的计算样式（尺寸、颜色、间距），确认与原生设置页一致。没测量过不得声称一致。

## 悬浮态与点击态必须实测

整体样式统一时，必须逐一测量默认、hover、active、focus 状态的实际计算样式（背景、边框、阴影、尺寸）；下拉面板等弹出层还要打开后测量，不能只测默认态就宣称对齐。

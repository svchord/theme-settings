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

- 面板外壳自己实现（`src/setting-panel.ts`），不用 `Plugin.setting`：`Setting` 只产扁平 `config-item`，
  没法复刻设置弹窗的侧栏与分组结构，标题、宽度也改不了。
- 桌面复刻设置弹窗：`.config__panel` = `.config__side`（228px 页签栏）+ `.config__tab-wrap > .config__tab-container > .config-group`。
- 移动端复刻抽屉：`.side-panel.side-panel--all` 全屏面板，从右滑入，顶部 `.toolbar` 带返回箭头。
- 入口是顶部图标，不注册宿主的插件设置入口（那里只会打开 `Setting` 的扁平面板）：
  桌面用 `addTopBar`，移动端 `addTopBar` 会直接 return，所以往 `#mobileTopBar` 补一个 `.toolbar__button`。
- 行结构照抄宿主：`.config-item > .config-item__main > (.config-name + .b3-label__text)`，控件是兄弟节点；switch 行用 `<label>`。
- 控件只用宿主的 `b3-switch` / `b3-select` / `b3-button`；颜色块是唯一需要自定义外观的控件（宿主没有）。
- 行标题与说明走 innerHTML（宿主同款结构），主题文件里的文本必须先过 `escapeHtml`。

## 样式验证

- 改面板结构后必须用 `siyuan-devtools` 读取实际渲染的计算样式（尺寸、颜色、间距），确认与原生设置页一致。没测量过不得声称一致。

## 悬浮态与点击态必须实测

整体样式统一时，必须逐一测量默认、hover、active、focus 状态的实际计算样式（背景、边框、阴影、尺寸）；下拉面板等弹出层还要打开后测量，不能只测默认态就宣称对齐。

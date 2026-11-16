# AGENTS.md

## 依赖

`siyuan-devtools`（`../siyuan-devtools`）和 `vite-plugin-siyuan`（`../vite-plugin-siyuan`）通过 `link:` 指向本地仓库。碰到问题直接改这两个本地项目的源码，不要在本仓库绕开。改完执行 `pnpm build`，否则链接到的还是旧的 `dist`。

## 提交

- `package.json` 和 `pnpm-lock.yaml` 里的 `link:` 改动禁止提交，留在工作区。
- 用户没有明确说“提交”时，改完只汇报结果，不要 `git commit`；等用户确认后再提交。

## 代码

- 注释只保留解释「为什么这么做」的必要说明（约束、陷阱、外部契约），不要复述代码。
- 用最简单的方式实现：能靠宿主已有的结构就不要自己造组件。
- 插件不内置任何主题开关：所有配置来自主题的 `theme-setting.json`，新增开关是改主题文件，不是改插件。
- 高级或主题专属能力放 `src/features/`，按 feature id / apply generator 注册；核心不按主题名分支。

## 设置面板

- 面板外壳自己实现（`src/panel/panel.ts`），不用 `Plugin.setting`：`Setting` 只产扁平 `config-item`，没法复刻设置弹窗的侧栏与分组结构。
- 桌面复刻设置弹窗（`.config__panel` / `.config__side` / `.config__tab-wrap`）；移动端复刻 `.side-panel--all` 全屏抽屉，顶部 `.toolbar` 带返回箭头。
- 入口是顶部图标，不注册宿主的插件设置入口。
- 行结构照抄宿主 `.config-item`，控件只用 `b3-switch` / `b3-select` / `b3-button`；颜色块是唯一需要自定义外观的控件。
- `title` / `description` 走 innerHTML，主题文件里的文本必须先过 `escapeHtml`。

## 样式验证

- 改面板结构或交互后，必须用 `siyuan-devtools` 读取实际计算样式（尺寸、颜色、间距），确认与原生设置页一致；默认、hover、active、focus 都要测，弹出层打开后测。没测量过不得声称一致。

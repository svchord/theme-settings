# AGENTS.md

## 依赖

`siyuan-devtools`（`../siyuan-devtools`）和 `vite-plugin-siyuan`（`../vite-plugin-siyuan`）通过 `link:` 指向本地仓库。碰到问题直接改这两个本地项目的源码，不要在本仓库绕开。改完执行 `pnpm build`，否则链接到的还是旧的 `dist`。

## 提交

- `package.json` 和 `pnpm-lock.yaml` 里的 `link:` 改动禁止提交，留在工作区。
- 用户没有明确说“提交”时，改完只汇报结果，不要 `git commit`；等用户确认后再提交。

## 代码

- 注释只保留解释「为什么这么做」的必要说明（约束、陷阱、外部契约），不要复述代码。
- 用最简单的方式实现：能靠宿主已有的结构就不要自己造组件。
- 主题专属开关来自主题的 `theme-setting.json`；只有跨主题都成立的开关才进内置 tab（`baseConfig`，id `__base__`），目前只有页签栏样式一项。主题声明同 id 时按 key 覆盖。
- 内置 feature 只有 `tab-bar`：页签几何属于插件，换任何主题都该在。其余 feature（ripple / slider / scroll-capsule / dialog-id / install-progress）是主题设计语言的一部分，由主题声明，切走就该消失。
- 高级或主题专属能力放 `src/features/`，按 feature id / apply generator 注册；核心不按主题名分支。

## 设置面板

- 面板外壳自己实现（`src/panel/panel.ts`），不用 `Plugin.setting`：`Setting` 只产扁平 `config-item`，没法复刻设置弹窗的侧栏与分组结构。
- 桌面复刻设置弹窗（`.config__panel` / `.config__side` / `.config__tab-wrap`）；移动端复刻 `.side-panel--all` 全屏抽屉，顶部 `.toolbar` 带返回箭头。
- 入口是顶部图标，不注册宿主的插件设置入口。
- 行结构照抄宿主 `.config-item`，控件只用 `b3-switch` / `b3-select` / `b3-button`；颜色块是唯一需要自定义外观的控件。
- `title` / `description` 走 innerHTML，主题文件里的文本必须先过 `escapeHtml`。

## 样式

- 样式用 SCSS + UnoCSS：`src/features/**/*.scss` 走 `@apply`，颜色只用宿主的 `--b3-*`，插件不定义也不读主题侧的 `--rc-*`（否则换主题就失效）。
- `tab-bar.scss` 通过 `?inline` 注入，所以它不会进 `index.css`，而是内联进 `index.js`。
- 手写 `--un-*` 中间变量是不对的：那些由 UnoCSS 生成，手写会和工具类产物冲突。要用颜色就写 `text-on-surface` / `bg-on-background/8`，不要手拼 `color-mix`。
- `flex: 0 auto` 和 `flex: none` **不等价**（前者可收缩、后者不可）。`flex-none` 只对应后者，需要 `0 1 auto` 时手写。

## UnoCSS 配置改动必须重启 watcher

`pnpm dev` 是 `vite build --watch`，**启动后不会重新加载 `uno.config.ts`**。

改配置后只等自动重建，`?inline` 的 SCSS 会保留**未展开的 `@apply` 字面量**原样注入到 `<style>` 里——构建成功、无警告，但页面完全没有样式。

症状：页面完全没有样式。`grep -c '@apply'` **不可靠**——注释里也会出现 `@apply`，必须排除注释再判断：

```bash
node -e "const s=require('fs').readFileSync('dist/index.js','utf8').replace(/\/\*[\s\S]*?\*\//g,'');console.log((s.match(/(^|[\n;{])\s*@apply\s+[^;]+;/g)||[]).length)"
```

输出不为 0 才是真的没展开。

处理：杀掉 watcher → 清缓存 → 重启。

```bash
rm -rf node_modules/.vite dist && pnpm dev
```

## 样式验证

- 改面板结构或交互后，必须用 `siyuan-devtools` 读取实际计算样式（尺寸、颜色、间距），确认与原生设置页一致；默认、hover、active、focus 都要测，弹出层打开后测。没测量过不得声称一致。
- 页签栏这类改版，必须同时验证：`data-ts-tab-style` 缺失（chrome）与 `=classic` 两种状态，以及在主题和思源默认主题下都正常。

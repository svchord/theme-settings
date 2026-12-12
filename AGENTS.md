# AGENTS.md

`theme-settings` 插件：给思源主题提供设置面板，以及跨主题都该成立的内置功能（页签栏、各类动画）。配套主题在 `../rem-craft-dev`。

## 依赖

`siyuan-devtools` 和 `vite-plugin-siyuan` 用 npm 上的版本，版本号跟 npm latest 对齐。确实要改它们的源码时才临时切到本地仓库（`link:../siyuan-devtools`、`link:../vite-plugin-siyuan`），直接去本地项目改，不要在本仓库绕开；改完在对应仓库执行 `pnpm build`，否则链接到的还是旧 `dist`。用完切回 npm 版本。

## 代码

- 注释只保留解释「为什么这么做」的必要说明（约束、陷阱、外部契约），不要复述代码。
- 用最简单的方式实现：能靠宿主已有的结构就不要自己造组件。
- 主题专属开关来自主题的 `theme-setting.json`；只有跨主题都成立的开关才进内置 tab（`baseConfig`，id `__base__`），目前只有页签栏样式与动画开关。主题声明同 id 时按 key 覆盖。
- 内置 feature 只有 `tab-bar` / `tab-anim` / `dock-anim` / `menu-anim` / `submenu-anim` / `popup-anim` / `av-tab-indicator`：页签几何与动画属于插件，换任何主题都该在。其余 feature（ripple / slider / scroll-capsule / dialog-id / install-progress）是主题设计语言的一部分，由主题声明，切走就该消失。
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

## 动效（M3 / Compose Material Catalog）

弹簧一律按 **M3 Expressive** 的 motion scheme 取值，不要用 Standard 档（Standard 过冲只有 0.15%，肉眼看接近 tween）。CSS 没有物理弹簧，按参数采样成 `linear()`：

| 档位            | 参数        | 0.1% 收敛         | 用在哪                                 |
| --------------- | ----------- | ----------------- | -------------------------------------- |
| fast spatial    | ζ0.6 / k800 | ~420ms，过冲 9.4% | 菜单 / 浮层的缩放（进出场）            |
| fast effects    | ζ1 / k3800  | ~149ms，无过冲    | 菜单 / 浮层的透明度                    |
| default spatial | ζ0.8 / k380 | ~450ms，过冲 1.5% | 页签指示条（Compose `DefaultSpatial`） |

- 曲线在 `src/features/motion.scss`（`$enter-easing` / `$fade-easing`）；页签指示条的曲线在主题 `tab-bar.scss` 与 `av-tab-indicator.ts` 各存一份，必须一致。
- 参考：Compose Material Catalog（`androidx/androidx` 的 `compose/material3/material3/samples/.../TabSamples.kt`）与 `MotionScheme.kt` / `tokens/ExpressiveMotionTokens.kt`；完整档位表和采样点见主题仓库 `../rem-craft-dev/AGENTS.md` 的「动效」一节。
- 时长由主题声明（`--ts-menu-*` / `--ts-layout-*`），插件只保留兜底值；同一段动效在插件（WAAPI）和主题（CSS）两边必须用同一条曲线、同一时长。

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

## 提交

- `package.json` 和 `pnpm-lock.yaml` 里的 `link:` 改动禁止提交，留在工作区。
- 用户没有明确说“提交”时，改完只汇报结果，不要 `git commit`；等用户确认后再提交。

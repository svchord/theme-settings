# AGENTS.md

`theme-settings` 插件：给思源主题提供设置面板和跨主题的内置功能（页签栏、动画）。配套主题在 `../rem-craft-dev`。

## 依赖

`vite-plugin-siyuan` 用 npm 版本；改它源码时才临时 `link:../<repo>`，改完 `pnpm build`，用完切回。`siyuan-devtools` 走全局 skill（MCP），不作为项目依赖。

## 代码

- 注释只解释「为什么」，不复述代码；最简实现，能靠宿主结构就不自己造组件。
- 主题专属开关放主题的 `theme-setting.json`；跨主题才进 `baseConfig`（id `__base__`），主题同 id 按 key 覆盖。
- 内置 feature：`tab-bar` / `tab-anim` / `dock-anim` / `menu-anim` / `submenu-anim` / `popup-anim` / `av-tab-indicator`；其余（ripple / slider / scroll-capsule / dialog-id / install-progress / layout-corners / preview-zoom / topbar-logo）由主题声明。核心不按主题名分支。

## 设置面板

- 外壳自己实现（`src/panel/panel.ts`），不用 `Plugin.setting`。
- 桌面复刻 `.config__panel` 设置弹窗；移动端复刻 `.side-panel--all` 抽屉。
- 入口是顶部图标；行结构照抄 `.config-item`，控件只用 `b3-switch` / `b3-select` / `b3-button`。
- `title` / `description` 走 innerHTML，外部文本先 `escapeHtml`。

## 样式

- SCSS + UnoCSS（`@apply`）；颜色只用宿主 `--b3-*`，不定义也不读主题的 `--rc-*`。
- `tab-bar.scss` 通过 `?inline` 注入（进 `index.js`，不进 `index.css`）。
- 不手写 `--un-*`（UnoCSS 生成）；`flex: 0 auto` ≠ `none`，需要可收缩时手写 `flex: 0 1 auto`。

## 动效（M3 / Compose Material Catalog）

- 弹簧六档沿用 Expressive 档，另加自定义 `layout-spatial`（ζ1 / k380 / 450ms，零过冲）；参数与采样时间窗见主题仓库 `AGENTS.md`。Standard 过冲只有 0.15%，不用。官方 spatial 档都会过冲，effects 档语义属于颜色和透明度，所以布局几何的补间单独走 `layout-spatial`。
- 曲线由 `src/features/motion.ts` 按档位生成。插件以 `:where(:root)` 低特异性注入默认值，主题可覆盖；CSS 通过 `--ts-motion-*` 读取，WAAPI 通过 `motionTiming` 读取。页签指示条优先读取主题 `--ts-tab-indicator-*`。
- Chrome 文档页签自身开合（`src/features/tab-bar/tab-anim.ts`）遵循 Chromium 页签槽位的 `EASE_OUT`（`1 - (1 - t)²`），双向 200ms。仅收起受思源移除期限约束。禁止将开合改为 M3 弹簧或读取 `--ts-layout-*`。侧窗带动整栏让位仍用 `layout-spatial`，页签选中指示条用 `default-spatial`。回归测试见 `tests/features/tab-anim.test.ts`。
- 菜单、侧窗仍保留 `--ts-menu-*` / `--ts-layout-*` / `--ts-dock-*` 覆盖入口，读不到时回落到对应档位。插件 WAAPI 与主题 CSS 必须同曲线同时长。
- 插件自定义浮层走通用协议（`src/features/menu-popup.ts`）：根节点加 `data-ts-popup="menu"`，先定位再显示（或 `visibility:hidden` 后在 rAF 中定位并显示）；关闭时在销毁内容前对根节点派发可取消的 `ts-popup-close` 事件，`detail.close` 里做真正的卸载/移除。监听器会把 `dispatchEvent` 拦下并先克隆退场，再调用 `detail.close()`；未装 theme-settings 或动效关闭时 `dispatchEvent` 返回 `true`，插件自行执行关闭。该协议归 `menuAnim` 开关，不进 `popupAnim`。若框架关闭时会延迟卸载或复用节点，`detail.close` 里要立即隐藏源节点（并暂停自身 transition），避免源节点叠在退场克隆下面，复用时在打开流程里清理内联样式。

## UnoCSS 配置改动必须重启 watcher

改 `uno.config.ts` 后 `?inline` 的 SCSS 会留未展开的 `@apply`（页面无样式、构建不报错）。处理：`rm -rf node_modules/.vite dist && pnpm dev`。判断产物要排除注释后数 `@apply`。

## 验证

- 改面板/交互后用全局 `siyuan-devtools` skill（`get_css_styles`）读实际计算样式对照原生设置页，默认、hover、active、focus 都测，弹出层打开后测。
- 页签栏改版要验 `data-ts-tab-style` 缺失（chrome）与 `=classic` 两种状态，以及在默认主题下正常。

## 提交

- `link:` 改动（package.json / pnpm-lock）不提交。
- 用户没明确说「提交」时只汇报，不 commit。

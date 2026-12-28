# AGENTS.md

`theme-settings` 插件：给思源主题提供设置面板和跨主题的内置功能（页签栏、动画）。配套主题在 `../rem-craft-dev`。

## 依赖

`vite-plugin-siyuan` 用 npm 版本；改它源码时才临时 `link:../<repo>`，改完 `pnpm build`，用完切回。`siyuan-devtools` 走全局 skill（MCP），不作为项目依赖。

## 代码

- 不需要向后兼容：主题与配套插件同步修改，旧字段、旧取值、旧布局直接替换或删除，不保留双模式开关、默认回退或迁移分支。
- 注释只解释「为什么」，不复述代码；最简实现，能靠宿主结构就不自己造组件。
- DOM Mutation 监听统一走 `src/dom-mutation.ts` 的 `watchMutations(options)`：薄原生句柄（每句柄独享一个原生实例，`observe(target, overrides?)` 多目标、`takeRecords(): MutationRecord[]`、`disconnect()` 丢弃待投递且可复用、`dispose()` 幂等销毁；仅保留 `targetFilter`（仅属性）与 `includeEditor: false` 轻过滤），不在其它文件直接创建原生 `MutationObserver`（`tests/mutation-architecture.test.ts` 守卫入口边界）；按 selector 跟踪元素增删/属性失格生命周期的通用场景用 `src/dom-elements.ts` 的 `watchElements`（同一 Element 一份 `IDisposable`，移动不重建），特殊迁移策略（select/switch/dock/tab）保留各自根级 reconciliation。绘制前控件根级同步走 `src/dom-sync.ts` 的 keyed microtask（不用 `setTimeout(0)`）；弹窗标记等帧级合批用 rAF；动画、菜单、输入法等依赖当帧状态的回调保持原生 MutationObserver 微任务同步执行，不塞进 microtask 队列。`switch` 视觉层用 `position: absolute` + CSS Anchor Positioning（`anchor()`/`anchor-size()`）跟随 input 几何，父级仅以 `ownedStyles` 持有者集合维护 `position: relative` 保留滚动容器原生裁剪，内联写入统一用 `src/dom.ts` 的 `ownedStyles`（只还原仍由插件持有的写入，宿主接管不覆盖），不读 `offset*`、不挂 `ResizeObserver`、不写像素坐标。
- 主题专属开关放主题的 `theme-setting.json`；跨主题才进 `baseConfig`（id `__base__`）。`__base__` 页签和内置 item id（`baseItemIds`）是保留命名空间，主题不能占用或替换；普通同 id tab 由主题整段替换，feature 同 id 用主题声明（省略 `when` 继承内置条件，`when: null` 清空为无条件，`options` 整体替换）。
- 设置项 `apply` 可省略（switch/select 只驱动条件时），省略后只参与 `showWhen` / `feature.when`；`color` 必须声明 `palette` 或 `variable` `apply`（`palette` 进 HCT 种子色弹窗且 default 须为 hex；`variable` 写 CSS 变量、进紧凑色板浮层（主色/预设色点 + hex/原生取色），default 可为 `'theme'`——不写变量走 CSS 兜底）。条件表引用未知 item、未知 `env.*` 或非法环境值会在解析期告警。
- 内置 feature：`tab-bar` / `tab-anim` / `dock-anim` / `menu-anim` / `submenu-anim` / `popup-anim` / `av-tab-indicator` / `bullet-line`；其余（ripple / slider / switch / scroll-capsule / dialog-id / install-progress / layout-corners / preview-zoom / topbar-logo / select）由主题声明。核心不按主题名分支。
- `select`（`src/features/select`）：共享 M3 Expressive select，仅用于 M3 设计语言（宿主增强由主题 `when.style=m3` 挂载；设置面板行的 select 在非 M3 设计语言下回落原生 `select.b3-select` 并跳过宿主增强），`field` 变体用于种子色浮层的配色风格字段（桌面按普通 select 收为 50px 高、8px 圆角、12×7.4px 箭头、值 13/20、label 10/14；移动端保持 Figma 56px、12px 圆角、24px 箭头槽、16/24 与 label 11/16），`compact` 变体用于设置行与宿主 `.b3-select` 替换（桌面按 ChromeOS 只取控件尺寸与圆角：36px 高 / 8px 圆角 / 13-20 字 / 左内距 16px、图标可见右距 16px；M3 折线箭头保持 Figma 可见尺寸 12×7.4px、文本与图标间距 8px，即 `padding-right:36px`；移动端 40px / 12px 圆角 / 16-24 字 / 0 16px 内距 / 24px 箭头槽）。菜单通过 portal 挂 `body`，按 Figma Expressive Menu 对齐（移动端分组卡片外圈 16px / 内角 8px、单组 16px、未选中项 4px、选中项及首尾边缘悬停项 12px；桌面收一档：外圈 12px / 内角 4px、未选中项 4px、选中项及边缘悬停项 8px；组间距 2px，净内距保持 4px；桌面 select 项最小高 36px、padding 8px 12px，移动端选项行 48px、胶囊 44px、padding 12px；未选中项不预留勾选槽，选中时前导区按 Compose `DropdownMenuItemContent` 横向展开 20px 勾选图标 + 8px 间距（FastSpatial）并淡入（FastEffects），取消时反向收起）并保留键盘导航（菜单打开时 DOM 焦点保留在 trigger、通过 `aria-activedescendant` 指向 option 的 combobox 模式，宿主整页重挂载时按 `id` 迁移现有 handle 不销毁菜单）；宿主替换只接管单值 `select.b3-select`（跳过 `multiple`、`size > 1`、`[data-theme-select-skip]`），原生 select 留在 DOM 中隐藏，选择时先写原生 value 再派发冒泡 `input` / `change`。宿主字体菜单触发字段 `input[data-type="fontFamilyMenu"]` 与 `[data-font-config-key]` 内的 `input.b3-select[data-menu="true"]` 由 `host-search.ts` 去掉 `readonly` 变成可输入筛选的 filled text field（桌面右内距 36px、12×7.4 箭头位于右距 16px；移动端右内距 56px、24px 箭头槽），交互参考 Compose Material Catalog `MultiAutocompleteExposedDropdownMenuSample` 的 token 行为（样式仍按 Figma Expressive）：输入框是逗号分隔 token 列表，打开时把已选值显示为带尾部 `, ` 的可编辑文本并把光标移到末尾、点击/聚焦触发字段始终移到末尾；输入或粘贴只按光标所在逗号 token 筛选（写入宿主隐藏筛选框，不直接沿用宿主 `label.dataset.search` 的多语言样式词匹配，而是按可见字体名重新过滤，不清空其他已选 token）；宿主菜单项仍是复选语义，勾选/取消后宿主写回最新已选列表时立即显示为「已选列表, 」、清空筛选恢复完整列表并把光标和 `scrollLeft` 移到末尾（否则宿主 `.b3-select` 的 `overflow: clip` + `ellipsis` 会把末尾光标和新词藏在可视区外），关闭后恢复已选值（不带尾部 `, `）；桌面非全屏菜单高度按样本封顶 280px（读取宿主内联 maxHeight 后取 min，items 最多 276px），移动端全屏底部菜单不参与封顶；接管宿主菜单方向键、Home/End、Enter 与 Escape/Tab 焦点管理，并在打开/过滤/勾选/取消后清掉宿主默认补上的 `b3-list-item--focus`（含宿主异步 `Jn` 给首项补的灰底，用 list class MutationObserver 持续清理，只保留键盘导航产生的焦点）；宿主字体菜单加 `theme-select-host-menu` 按 Figma Expressive Menu Groups=1 呈现（移动端面板 16px / 未选中 4px / 选中 12px、最小 48px 行 / 44px 胶囊、未选中项 padding 12px；桌面面板 12px / 未选中 4px / 选中 8px、最小 36px 行 / 32px 胶囊、未选中项 padding 8px 12px，不写死高度；surface-container-low、level2 阴影（对齐 select 分组卡片）、选中项 tertiaryContainer/onTertiaryContainer + 前置勾选与可见文案；未选中项不预留勾选槽；宿主增删 `.b3-menu__checked` 时由 MutationObserver 同步行 class `theme-select-host-selected`（不用 `:has()`，避免 500+ 行整表样式重算），选中项通过注册长度属性驱动前导槽从 0 到 28px（行 `padding-left` 12→40px，FastSpatial，收起时用 `max()` 把弹簧过冲钳回静止位置，行 `contain: layout` 隔离列表重排）配合行 `::after` 在左 12px 处以固定 20px mask 按槽宽裁切勾选图标并淡入淡出（FastEffects），菜单打开首帧后再挂 `theme-select-host-menu--ready` 启用过渡，宿主的 `.b3-menu__checked` 仅保留状态与筛选判断并视觉隐藏；点击触发字段箭头可收起/展开筛选菜单）。
- 调色板 apply 的 `schemeFrom` 把该 select（支持 option `group`）并入种子色浮层，不再单独成行，种子的 `disabledWhen` / `force` 由浮层锁定态消费，外部种子行始终可编辑。浮层在声明 `schemeFrom` 时只保留色相滑杆，并把色相规范化为 `Hct.from(hue, 60, 45)` 的 hex（彩度 <4 的原生取色忽略；tone 45 保证 tone 98 文字达到 4.5 对比度）。浮层内风格复用 `select` 功能的 `field` 变体（M3 Expressive Filled Text field + Menu：菜单根容器透明、无统一底面与阴影，每个分组卡片独立使用 surfaceContainerLow、level2 阴影与 Figma 阶梯圆角（移动端外圈 16px / 内角 8px、未选中项 4px、选中与边缘悬停 12px；桌面收一档为外圈 12px / 内角 4px、未选中 4px、选中与边缘悬停 8px）与 surfaceContainerLow，组间距 2px；选项为 48dp 触摸行、44dp 视觉胶囊、labelLarge 14/20 medium 字距 0.1px，选中项带 tertiaryContainer/onTertiaryContainer 且勾选在 leading；字段遵循 Design Kit Expressive Text field：移动端 56dp 高、12dp 圆角、24dp 箭头槽，标签 11/16 medium 字距 0.5px、值 16/24 regular 字距 0.5px（桌面按普通 select 收为 50dp 高、8dp 圆角、12×7.4dp 箭头，值 13/20、label 10/14），辅助文案 11/16 medium 字距 0.5px）。内嵌风格时浮层自上而下为风格字段、色相滑杆、种子色 Hero（仅标签与 16/24 等宽 HEX，色相读数只出现一次在滑杆行）、角色色卡、操作行，滑块不夹在色块之间；菜单分组为「内置配色」（默认 GM3 与 Material 3 基线紫）在前、「动态配色」（四个 2025 变体）在后。
- `m3` 配色只用 MCU 0.4.0 的 2025 四变体（`tonal-spot` / `expressive` / `vibrant` / `neutral`），全部只读取种子色相；平台与对比度固定使用规范默认值 `phone` / `0`（不暴露设置项）。Scheme 缓存键为种子、变体与明暗。只认当前选项值，未识别的旧值由 `resolveValue` 回落到配置默认值，不做映射或迁移；`gm3` 是主题内置预设，不输出动态角色；`baseline` 静态输出 Figma Material 3 Design Kit `M3` 集合的 Light/Dark 基线紫 48 角色（MCU 0.4.0 生成不出这组值）。同一项的 `force` 可写多条规则，按顺序取第一条命中的，用于不同预设锁定不同种子色。
- `bullet-line`（列表子弹线，`bulletLine` 开关、`bulletLineColor` 颜色）：实测光标祖先链各级圆点（优先 `svg`、否则 `action`）中心，连线画在父项 `::after`（`data-ts-bullet-segment`，含半线宽补偿让描边中心对齐），圆点着色走 `data-ts-bullet-active`，保留宿主 `.li::before` 原生缩进线不隐藏；颜色变量 `--ts-bullet-line-color`（`bulletLineColor.default = 'theme'`，默认不写变量走 SCSS 兜底 `--b3-theme-primary`；色板浮层里点「主题主色」圆点即恢复 `'theme'`）。
- feature 的资源与监听统一登记到 `context.disposables`（监听优先用 `addDisposableListener`）；`insertStyle` 只移除自己创建的 `<style>` 节点。

## 设置面板

- 外壳自己实现（`src/panel/panel.ts`），不用 `Plugin.setting`。
- 桌面复刻 `.config__panel` 设置弹窗；移动端复刻 `.side-panel--all` 抽屉。
- 入口是顶部图标；行结构照抄 `.config-item`，控件用 `b3-switch` / `select` 功能 / `b3-button`；`select` 行按当前设计语言选择控件：M3 用共享 `mountSelect`，其他设计语言用带 `data-theme-select-skip` 的宿主原生 `select.b3-select`。切换设计语言时重建面板并销毁上一批行，释放 M3 select 样式引用。
- `title` / `description` 等主题文本一律用 `textContent`，不走 innerHTML。面板首/尾分组标记与空组隐藏由 `syncGroupEdges` 统一维护（对应宿主 `.config-group--first/last`）。

## 样式

- SCSS + UnoCSS（`@apply`）；颜色只用宿主 `--b3-*`，不定义也不读主题的 `--rc-*`。
- `tab-bar.scss` 通过 `?inline` 注入（进 `index.js`，不进 `index.css`）。
- 不手写 `--un-*`（UnoCSS 生成）；需要可收缩时显式写 `flex: 0 1 auto`（`flex: 0 auto` 展开虽等价，但不要写成不收缩的 `flex-none` / `0 0 auto`）。

## 动效（M3 / Compose Material Catalog）

- 弹簧六档沿用 Expressive 档，另加自定义 `layout-spatial`（ζ1 / k380 / 450ms，零过冲）；参数与采样时间窗见主题仓库 `AGENTS.md`。Standard 过冲只有 0.15%，不用。官方 spatial 档都会过冲，effects 档语义属于颜色和透明度，所以布局几何的补间单独走 `layout-spatial`。
- 曲线由 `src/features/motion.ts` 按档位生成。插件以 `:where(:root)` 低特异性注入默认值，主题可覆盖；CSS 通过 `--ts-motion-*` 读取，WAAPI 通过 `motionTiming` 读取。页签指示条优先读取主题 `--ts-tab-indicator-*`。
- Chrome 文档页签自身开合（`src/features/tab-bar/tab-anim.ts`）遵循 Chromium 页签槽位的 `EASE_OUT`（`1 - (1 - t)²`），双向 200ms。仅收起受思源移除期限约束。禁止将开合改为 M3 弹簧或读取 `--ts-layout-*`。侧窗带动整栏让位仍用 `layout-spatial`，页签选中指示条用 `default-spatial`。回归测试见 `tests/features/tab-anim.test.ts`。
- 菜单、侧窗仍保留 `--ts-menu-*` / `--ts-layout-*` / `--ts-dock-*` 覆盖入口，读不到时回落到对应档位。插件 WAAPI 与主题 CSS 必须同曲线同时长。
- 插件自定义浮层走通用协议（`src/features/menu-popup.ts`）：根节点加 `data-ts-popup="menu"`，先定位再显示（或 `visibility:hidden` 后在 rAF 中定位并显示）；关闭时在销毁内容前对根节点派发可取消的 `ts-popup-close` 事件，`detail.close` 里做真正的卸载/移除。监听器会把 `dispatchEvent` 拦下并先克隆退场，再调用 `detail.close()`；未装 theme-settings 或动效关闭时 `dispatchEvent` 返回 `true`，插件自行执行关闭。该协议归 `menuAnim` 开关，不进 `popupAnim`。若框架关闭时会延迟卸载或复用节点，`detail.close` 里要立即隐藏源节点（并暂停自身 transition），避免源节点叠在退场克隆下面；源节点隐藏时协议会清掉退场标记，复用重开可正常再播进场。

## UnoCSS 配置改动必须重启 watcher

改 `uno.config.ts` 后 `?inline` 的 SCSS 会留未展开的 `@apply`（页面无样式、构建不报错）。处理：`rm -rf node_modules/.vite dist && pnpm dev`。判断产物要排除注释后数 `@apply`。

## 验证

- M3 组件规格与交互状态同时对照 Figma Material 3 Design Kit（Expressive）和 Google 官方 Compose Material Catalog（Compose Material 3 参考 App），不要只看 Figma；用 Compose 实际行为补齐设计稿缺失的状态（如 Menu 首尾项 hover 外缘圆角）。
- 改面板/交互后用全局 `siyuan-devtools` skill（`get_css_styles`）读实际计算样式对照原生设置页，默认、hover、active、focus 都测，弹出层打开后测。
- 页签栏改版要验 `data-ts-tab-style` 缺失（chrome）与 `=classic` 两种状态，以及在默认主题下正常。

## 提交

- `link:` 改动（package.json / pnpm-lock）不提交。
- 用户没明确说「提交」时只汇报，不 commit。

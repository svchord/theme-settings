# Changelog

## [0.3.0](https://github.com/svchord/theme-settings/compare/v0.2.1...v0.3.0) (2026-12-28)


### Features

* **topbar-logo:** 增加顶栏思源图标可装配功能 ([2c6b172](https://github.com/svchord/theme-settings/commit/2c6b17238b5dfb64fa9a0c9fa88e97b0ed1b1299))
* 内嵌 M3 配色方案选择并移除旧版兼容分支 ([b456259](https://github.com/svchord/theme-settings/commit/b456259c17da52f9ebe1d531121d57d27b3dcda9))
* 抽取可复用 M3 select 并对齐宿主字体菜单 ([d3b9656](https://github.com/svchord/theme-settings/commit/d3b9656f2cbd55d36396adcad62ea06353c51b6c))
* 支持在取色浮层切换 M3 风格，修复跨窗口保存与设置同步问题 ([f95e062](https://github.com/svchord/theme-settings/commit/f95e062f345e44b863b1747a28c35415b8b5a059))
* 新增 M3 开关视觉接管功能 ([5697efd](https://github.com/svchord/theme-settings/commit/5697efd2170b79e7225b8aac5e306569111dce9d))
* 新增列表子弹线与色板取色浮层，重构 M3 取色面板并优化滑块重排 ([82ed895](https://github.com/svchord/theme-settings/commit/82ed895649b30221a64f1959e7b43f6f8f0ec01b))


### Bug Fixes

* **preview-zoom:** 修复客户端关闭预览结尾上下裁切跳变 ([28ecc0a](https://github.com/svchord/theme-settings/commit/28ecc0aaf652c8013afbc9c7026039603e44b85e))
* 修复浮层复用、水波纹残留与配置重读缺陷并收敛配置契约 ([607755b](https://github.com/svchord/theme-settings/commit/607755bc6152dfc35c18e5ab71dee6e553469d59))
* 字体下拉按 token 筛选并对齐宿主菜单交互 ([1ddb2bd](https://github.com/svchord/theme-settings/commit/1ddb2bd5e6b1774dc7d8ca79c053d4c5b0149107))
* 对齐 Compose 分组菜单阴影并统一种子色 Hero ([74cd0b1](https://github.com/svchord/theme-settings/commit/74cd0b1fa9d83e9054289ac566067e5f301098ef))
* 对齐 select 宿主菜单与桌面尺寸 ([59b6c2b](https://github.com/svchord/theme-settings/commit/59b6c2bfe4017f89ae240f57f88b872d6e263b7d))
* 对齐子菜单锚点位置 ([c50bbea](https://github.com/svchord/theme-settings/commit/c50bbeac4844eaee2c55d12dcf7aecaedeb4b5f3))
* 对齐字体菜单勾选动效与种子色字段桌面尺寸 ([ebf2699](https://github.com/svchord/theme-settings/commit/ebf2699d39072c995d039cfcc57d19f56701b8c8))
* 统一 DOM 监听与控件生命周期，修复设置页闪烁和开关跳动 ([2624e74](https://github.com/svchord/theme-settings/commit/2624e74ca3c987df471f1af09b465d0a9e2a0bb1))


### Performance Improvements

* 优化字体菜单选中切换并隔离非 M3 select ([7611fef](https://github.com/svchord/theme-settings/commit/7611fef3fb81bb866f48e7221d277add2059362d))
* 避免字体菜单空筛选派发与重复扫描 ([1e254be](https://github.com/svchord/theme-settings/commit/1e254bea7566e2b3bd20f93183eb8fba0489a1d3))

## [0.2.1](https://github.com/svchord/theme-settings/compare/v0.2.0...v0.2.1) (2026-12-22)


### Bug Fixes

* **dock:** 观察 DOM 状态并统一 dock 切换动画 ([7783af2](https://github.com/svchord/theme-settings/commit/7783af29b95cb45256f351b7197701e0cfc0816a))

## [0.2.0](https://github.com/svchord/theme-settings/compare/v0.1.0...v0.2.0) (2026-12-20)


### Features

* **color-panel:** 种子色面板按 M3 list 组织，外观走主题契约 ([c782194](https://github.com/svchord/theme-settings/commit/c782194334852b6fc0da35bcd51e711b0b11a123))
* **color:** 支持 M3 动态配色风格并优化 HCT 取色面板 ([0987a4e](https://github.com/svchord/theme-settings/commit/0987a4ef592386d38487ed82440a579dc478e619))
* **config:** 依赖项不可用时禁用而不是隐藏，页签栏样式改成禁用 + 说明 ([5c9c51a](https://github.com/svchord/theme-settings/commit/5c9c51a1c36ce3d5dcac753e971799235de8d490))
* **config:** 内置面板加停靠栏开关 ([0ce526c](https://github.com/svchord/theme-settings/commit/0ce526c01fad3dbdd94cc6e4ada39182b784b8e6))
* **config:** 引入 env 环境条件与 force 强制值，顶栏融合关闭时页签栏退回经典 ([cd77a9e](https://github.com/svchord/theme-settings/commit/cd77a9e148d8c597e532e4bd963dd9cd7c303c2e))
* **dialog-id:** 按宿主结构特征登记弹窗，取消标题兜底 ([09aea10](https://github.com/svchord/theme-settings/commit/09aea1091cffc852bd125501ab93c538575264ce))
* **dialog-id:** 补 notebook-settings 规则 ([f28acda](https://github.com/svchord/theme-settings/commit/f28acda11fc7d4e62be83ebd7f410493efb8aebf))
* **dock-anim:** 侧窗开合宽度改由插件补间，时序统一走主题变量 ([2f47fa3](https://github.com/svchord/theme-settings/commit/2f47fa31924921f61773b88487238c8ede33ab89))
* **dock-anim:** 停靠栏固定/浮动过渡 ([6c4d7c9](https://github.com/svchord/theme-settings/commit/6c4d7c9c8a192b1d3920825afd071a289c5a8664))
* **dock-anim:** 固定/浮动切换时中间区跟着伸缩 ([461d8db](https://github.com/svchord/theme-settings/commit/461d8db85d972f666b5fc0ad432639a7c30bde5a))
* **dock-anim:** 显隐加位移动画，时序改由主题声明 ([70bcd7a](https://github.com/svchord/theme-settings/commit/70bcd7a6412e29b7b07dbf8331cf290d6d8ec280))
* **env:** 暴露 env.themeMode，补齐 disabledWhen 的 schema ([4de4004](https://github.com/svchord/theme-settings/commit/4de40040cac51af808441e3e2a619702783faaf5))
* feature 设置支持 showWhen 与自定义分组标题 ([97fc4b2](https://github.com/svchord/theme-settings/commit/97fc4b2f7bcf5d963778cab46a0c6c641fb5237a))
* **layout-corners:** 内容页四角按几何打标 ([77132b4](https://github.com/svchord/theme-settings/commit/77132b4cb3d65ec1e43e3e6da87a6692ef8bf1e3))
* **menu-origin:** 菜单缩放起点跟随触发它的指针 ([a56233b](https://github.com/svchord/theme-settings/commit/a56233bc82074298956132efaa3c59e19b286259))
* **menu:** select 下拉与子菜单同步菜单动画 ([46c8680](https://github.com/svchord/theme-settings/commit/46c8680b7c0cbd93d4d1f2da789147b831c34545))
* **menu:** 增加插件菜单式浮层动效协议 ([81aa3cd](https://github.com/svchord/theme-settings/commit/81aa3cd8a79f44660cd51d5d679932eb55cf8b70))
* **menu:** 子菜单动画拆成独立 feature 开关 ([17aa0f7](https://github.com/svchord/theme-settings/commit/17aa0f7f30b86e7e641fe1cdceed9284c85abf77))
* **menu:** 菜单动画改成内置 feature，CSS 与宿主方法劫持都放插件侧 ([63819f1](https://github.com/svchord/theme-settings/commit/63819f1a5f197945c4beae3cc6c12cd4e8c79277))
* **menu:** 进场由插件打类触发，补 remove/fn__none 两条关闭路径的退场动画 ([9d7644e](https://github.com/svchord/theme-settings/commit/9d7644eaad1014b2328e7710758b5f77c22d8490))
* **motion:** 统一 Expressive 动效令牌并改进动画衔接 ([14aa7b6](https://github.com/svchord/theme-settings/commit/14aa7b62e17d772b02e2086a36988a78bfe5d4df))
* **motion:** 菜单退场改 Expressive 弹簧 ([7d182ae](https://github.com/svchord/theme-settings/commit/7d182ae7100c2ef133426582d78701e1420be23c))
* **popup-anim:** 文档图标与日期选择器浮层补进出场动画 ([8876284](https://github.com/svchord/theme-settings/commit/8876284bcae3d4128e4bf9d124a32f7752071288))
* **popup-motion:** 类菜单浮层复用菜单动效 ([f1dea65](https://github.com/svchord/theme-settings/commit/f1dea65a1193e8c9d05fe52e76ad9681432900af))
* **preview-zoom:** 新增预览缩放功能 ([c7a63f3](https://github.com/svchord/theme-settings/commit/c7a63f32b430207a3475572b488d373b44061d43))
* **ripple:** 改用 Compose 的实心圆公式，恢复扩散观感 ([0b916f8](https://github.com/svchord/theme-settings/commit/0b916f84257ea5b8d60791847011ebc9e4a0289d))
* **ripple:** 给宿主元素打 theme-ripple-host 标记 ([aded533](https://github.com/svchord/theme-settings/commit/aded533df3bf709eb30a791b8786e1b711b52840))
* **schema:** 配置 schema 移交插件维护 ([7383816](https://github.com/svchord/theme-settings/commit/7383816243ed771c4747fc5766e40c5b0cc66794))
* **scroll-capsule:** 桌面端热区按指针位置扩到编辑区顶底 ([06fec80](https://github.com/svchord/theme-settings/commit/06fec8078327dbad0c1237e98521f2ff86b5dee3))
* **slider:** 用两段真实轨道替换 mask，去掉滑块开关 ([e3993b6](https://github.com/svchord/theme-settings/commit/e3993b6a6e4f6feeb936bd27fac14bc72e7b2fc9))
* **tab-anim:** 原生过渡改为纯 CSS（[@starting-style](https://github.com/starting-style) 补打开方向），开关文案统一为「动画优化」 ([66b8d26](https://github.com/svchord/theme-settings/commit/66b8d26aac7c817765c270829ce3fab1fe942278))
* **tab-anim:** 页签开合动画改由插件驱动，对齐 Chrome 曲线 ([d6bc1ac](https://github.com/svchord/theme-settings/commit/d6bc1ac4984733c4914d2c3c97977a023eb8ba74))
* **tab-bar:** 推迟白名单扩到各面板通用的 .b3-list-item ([9791bc0](https://github.com/svchord/theme-settings/commit/9791bc0f5ce4f852e04fb6472678c80b4b59c1e7))
* **tab-bar:** 推迟编辑器创建改为「用户主动开页签」白名单 ([444d11b](https://github.com/svchord/theme-settings/commit/444d11bc38faacb906c5acf632d9541e5c5c9007))
* **tab-bar:** 数据库视图切换条指示条跟手滑动 ([2f6745e](https://github.com/svchord/theme-settings/commit/2f6745ec477c9754afdf8aabcf12f386a0f51c02))
* **tab-bar:** 模型创建改由展开动画的 finished 触发，不再靠 setTimeout 猜时间 ([782ea9e](https://github.com/svchord/theme-settings/commit/782ea9e605c4c6858f031b6964d24ff9aebe3f30))
* **tab-bar:** 页签栏几何作为跨主题内置功能 ([982b24f](https://github.com/svchord/theme-settings/commit/982b24fd6d6e6e50c8da3a806d340b6aad89f952))
* 主题设置插件首个版本 ([ded9526](https://github.com/svchord/theme-settings/commit/ded95263b70524b918a6c11a4976a8300023d125))
* 取色面板与滑块对齐宿主结构与配色 ([4852b39](https://github.com/svchord/theme-settings/commit/4852b3988c7ede7fd7a051d2ac3eeaa1190b83e7))
* 增加 feature 扩展与 Material Web 水波纹 ([a3c678d](https://github.com/svchord/theme-settings/commit/a3c678ded6e5b501dcd027dde6feb89247122455))
* 增加弹窗定位与主题 feature 注册能力 ([ca311cd](https://github.com/svchord/theme-settings/commit/ca311cdf4f88335004b4315d2f10efd72e02daee))
* 增加滑块增强与圆角手柄 ([8f2da76](https://github.com/svchord/theme-settings/commit/8f2da76494d1f4be677845da6d8918329d9d5a70))
* 弹窗分类属性与安装按钮环形进度 ([bc32a56](https://github.com/svchord/theme-settings/commit/bc32a56fa5500065a16fd45f5c8afdf44590b949))
* 支持种子色生成整套 M3 调色板 ([8d414c8](https://github.com/svchord/theme-settings/commit/8d414c8bf143c4a8abb88a6b8b2b8514607f7152))
* 种子色改为 Material Web 风格取色面板 ([ea93267](https://github.com/svchord/theme-settings/commit/ea9326701b0682ec3f21f148f1f435b2b7f95135))


### Bug Fixes

* **color-panel:** 去掉原生取色器改可编辑 hex，重复打开不再叠面板，补 M3 进场动画 ([b128f18](https://github.com/svchord/theme-settings/commit/b128f1849191c79e922149698e92eb8d0901fce4))
* **color-panel:** 去掉色相条，按 theme-changer 结构收口 ([14019af](https://github.com/svchord/theme-settings/commit/14019af7bb93903cba559f7d6140d98770bf85df))
* **color-panel:** 同锚点重复点击不再重开，进场改用 M3 Expressive 弹簧 ([3760464](https://github.com/svchord/theme-settings/commit/3760464f62fa128c95accf744e6fe999c7afab49))
* **color-panel:** 层级跟随宿主计数，避免被设置弹窗盖住 ([f0b90a9](https://github.com/svchord/theme-settings/commit/f0b90a9d837a255c8e682eee5b89234fe6911e6e))
* **color-panel:** 恢复原生取色器，HCT 下加色板条，补退场动画，缩放起点跟随锚点 ([1647932](https://github.com/svchord/theme-settings/commit/16479320582b6268221ac90600e0cc1a0d8031da))
* **config:** force 钉住的依赖项按生效值参与条件判断 ([e41a8fd](https://github.com/svchord/theme-settings/commit/e41a8fd97e8dc5635dfffbfe743b8d656fee93fc))
* **config:** 内置 tab 固定排在面板最前 ([55a4be3](https://github.com/svchord/theme-settings/commit/55a4be330621f50569f99c7a38e5eac8a0f23eb5))
* **dock-anim:** 修复浮动转固定时被编辑区顶部遮挡 ([f331d8e](https://github.com/svchord/theme-settings/commit/f331d8e9391182d41086c7faf495770c3cdbf874))
* **dock-anim:** 右侧页签让位取最右分屏的页签栏，目标算法保持原样 ([8e9451a](https://github.com/svchord/theme-settings/commit/8e9451aad58a5bcaa43ad924db8b1f889462efc0))
* **dock-anim:** 右侧页签让位改补宿主实际用的 margin-right ([268372c](https://github.com/svchord/theme-settings/commit/268372c8e9b0a8a4d751d71abbc1a770931f0fea))
* **dock-anim:** 固定/浮动切换时补间顶栏页签容器的 padding ([9d31c58](https://github.com/svchord/theme-settings/commit/9d31c58a22ec8359a785f928c60cf1b83963156b))
* **dock-anim:** 固定态开合只做宽度，不再淡入淡出 ([e5d8cc3](https://github.com/svchord/theme-settings/commit/e5d8cc3bf8eaca76913db3b22b68115afba9a481))
* **dock-anim:** 尺寸补间单独一条时间线，关闭时不再反向增长 ([964064b](https://github.com/svchord/theme-settings/commit/964064b7a3f06b7cba0c71cc64b278b5712bf2f3))
* **dock-anim:** 按当前尺寸续播侧窗动画并同步页签让位 ([ef72c28](https://github.com/svchord/theme-settings/commit/ef72c28ed6ae6402468275c111587dd43d156887))
* **dock-anim:** 收起侧窗时保留面板并在动画结束或中断时清理状态 ([4eb2c73](https://github.com/svchord/theme-settings/commit/4eb2c739f0beac898fd6570debd1c3e25d45e47b))
* **dock-anim:** 浮动切回固定时补临时层级，避免被中间区盖住 ([475e43b](https://github.com/svchord/theme-settings/commit/475e43bc5dc9dce858bd87a54de058044c03e6a1))
* **dock-anim:** 空面板不再留下浮层，固定/浮动切换不补外观 ([923a363](https://github.com/svchord/theme-settings/commit/923a36317a401c87d175e79db45144ba792c06cb))
* **dock-anim:** 统一响应式浮动补间并隐藏切换垫色 ([dc30d27](https://github.com/svchord/theme-settings/commit/dc30d2744f371fea8e95f9dc462b9e8ce9ceed4b))
* **dock-anim:** 避免拖拽分割线后重播开合动画 ([6bcce48](https://github.com/svchord/theme-settings/commit/6bcce48afe8ca830e571a9a1de74074f7a3f81a9))
* **dock-anim:** 页签让位按每个分屏的页签栏分别补间 ([f7d6278](https://github.com/svchord/theme-settings/commit/f7d627860b099d694c41fea2875d5bbaa23de1c2))
* **dock-anim:** 顶栏融合未开启时不补页签容器 padding ([87a8074](https://github.com/svchord/theme-settings/commit/87a807439364789ea2d0fa08cee595fc781dfbb7))
* **layout-corners:** 圆角标记改用 data-theme-corners ([615c195](https://github.com/svchord/theme-settings/commit/615c1959b7d47849f1c68171c73b2b3fb4e8db17))
* **motion:** 布局几何改用无过冲弹簧，归一化采样末点消除收尾跳变 ([4a6a867](https://github.com/svchord/theme-settings/commit/4a6a867bff2afc6bd8ef24feb71a7c0edc86f858))
* **motion:** 改善弹簧动效中断衔接并对齐涟漪与进度波形时序 ([edb71f7](https://github.com/svchord/theme-settings/commit/edb71f7bb249aa1eb8bcf763acc3c8a01d160af7))
* **panel:** 刷新不再创建面板，只原地重绘已打开的内容 ([87f7f6e](https://github.com/svchord/theme-settings/commit/87f7f6eeb8fa992062b66d281fa4de06a29f1f14))
* **panel:** 自建抽屉接管滚动容器并复用宿主搜索栏 ([a61012b](https://github.com/svchord/theme-settings/commit/a61012b8f895b7c4f7c74d0391a5bb8d544138ea))
* **panel:** 面板关掉后仍被当成打开，refresh 会把它重新弹出来 ([88f2216](https://github.com/svchord/theme-settings/commit/88f2216c93cad2b19a4c325b972bcc679182829c))
* **ripple:** 宿主定位上下文丢失时 surface 会铺满整个视口 ([0fe1502](https://github.com/svchord/theme-settings/commit/0fe150225482d4434d4b2a40e7db7bc5ca7b6c92))
* **scroll-capsule:** 热区左边界取胶囊实际左缘，覆盖到编辑区右缘 ([1df05cd](https://github.com/svchord/theme-settings/commit/1df05cd096b826596f6846106df007a7d5692629))
* **slider:** 改为观察 aria-label 跟随宿主的块序号变更 ([5c9bd03](https://github.com/svchord/theme-settings/commit/5c9bd03733f2d1b1f820a50f54c8bbd080d8f121))
* **slider:** 触屏拖动时按帧重算装饰层，修复手柄不跟手 ([f0587e4](https://github.com/svchord/theme-settings/commit/f0587e4b4cf05037acb322cf2ec8248eb1288880))
* **submenu:** 修掉子菜单飞出屏幕和首项错位 ([06e52f7](https://github.com/svchord/theme-settings/commit/06e52f7a225efa8a812e6141fc9c5455d5600031))
* **submenu:** 退场改回原位演出，修掉底部空白 ([7ce855f](https://github.com/svchord/theme-settings/commit/7ce855ff94b990eb651de13bb5d4635c41995706))
* **tab-anim:** 关闭开关后不再注入 CSS 过渡，开合完全交回宿主 ([9f22e49](https://github.com/svchord/theme-settings/commit/9f22e4904dd49769df5df99543cdba9fe060ba27))
* **tab-anim:** 恢复 Chromium 页签槽位的 200ms 二次缓出 ([87ead80](https://github.com/svchord/theme-settings/commit/87ead80ee5ae7545c575d0cac49b84060ebd07fb))
* **tab-bar:** 展开/收起缓动改回 Chromium EASE_OUT 的精确等价形式 ([a2c2147](https://github.com/svchord/theme-settings/commit/a2c2147ee327f2a2b7066142df940676a4c85b30))
* **tab-bar:** 展开动画避开重活期，肩部凹弧随宽度渐显 ([3efe608](https://github.com/svchord/theme-settings/commit/3efe6084564b9c9cec1316f41b5f9305114a8eb1))
* **tab-bar:** 左右肩用各自的渐显窗口 ([505b83b](https://github.com/svchord/theme-settings/commit/505b83bfe1de3ff155d632469bcbf34f3c1488fb))
* **tab-bar:** 左肩提前到起步阶段出现 ([114fe1c](https://github.com/svchord/theme-settings/commit/114fe1c736420b5fee77765b916ac0a5f58eb0af))
* **tab-bar:** 按持续时间等重活结束，避开思源渲染文档的那波重帧 ([f94ef00](https://github.com/svchord/theme-settings/commit/f94ef0036fec7fc8a66cd3c937a007f265b5d494))
* **tab-bar:** 推迟 Protyle 创建只作用于中间区域，修复侧栏 data 变 undefined ([ff53f95](https://github.com/svchord/theme-settings/commit/ff53f951e7216a3d730768c529b1cab349791c01))
* **tab-bar:** 推迟 Protyle 创建让展开动画独占主线程，曲线对齐 Chromium ([787f853](https://github.com/svchord/theme-settings/commit/787f8534c4b7cd7bd3adda0dbd9630f42a91c555))
* **tab-bar:** 肩部渐显改为按动画进度，修掉看起来的跳变 ([a38b77d](https://github.com/svchord/theme-settings/commit/a38b77d601d0612218379f2f0b534bd966e88d25))
* **tab-bar:** 页签压到 0 宽时关闭按钮会溢出 ([15c5c89](https://github.com/svchord/theme-settings/commit/15c5c89e8f96e9c36058f03e9b223dad3c6b88d6))
* **tab-bar:** 页签压到 0 宽时图标也会溢出 ([5132027](https://github.com/svchord/theme-settings/commit/5132027863efebb8d59db60c7c32b199b4d8a3f3))
* **tab-bar:** 页签多时下拉页签按钮被裁掉 8px ([3594f1a](https://github.com/svchord/theme-settings/commit/3594f1ab38ef908598752a65e97a0fe58dbe3af9))
* 优化弹窗布局识别与单输入场景 ([0f65676](https://github.com/svchord/theme-settings/commit/0f656763131be087847d686c22c6e5e191e79e59))
* 对齐配置校验规则并完善插件行为测试 ([2e02442](https://github.com/svchord/theme-settings/commit/2e0244288a3c2b60f5c32e09cb36d94ffb919e6f))
* 水波纹回退色改用 currentColor ([5ab956f](https://github.com/svchord/theme-settings/commit/5ab956f9a9ed2a3fbbe452ae06639619c24a5fca))


### Performance Improvements

* **dock-anim:** 去掉 pointerdown 热路径上的强制布局与无谓样式写入 ([3cdfc3c](https://github.com/svchord/theme-settings/commit/3cdfc3c52863ce509c3227fd21a5e76a8cb66c23))
* **dock-anim:** 收尾不再取消已播完的动画，避免多算一次样式 ([11d0281](https://github.com/svchord/theme-settings/commit/11d0281710a1b746d29299b7de0839d11bbeb1d7))
* **tab-anim:** 开合动画对齐到可绘制的帧，去掉首帧跳变 ([c27114f](https://github.com/svchord/theme-settings/commit/c27114f71d5e1104b9249fa3faad040789c5ba27))


### Reverts

* **ripple:** 只给宿主打标记，不再接管底色 ([f40069c](https://github.com/svchord/theme-settings/commit/f40069c1d5a6af889d3fe852fcdee582b3a795f1))
* **tab-bar:** 回退页签子元素的尺寸调整 ([a0b1b9b](https://github.com/svchord/theme-settings/commit/a0b1b9b55bb057e1833dbaaa201ed246a557a48b))

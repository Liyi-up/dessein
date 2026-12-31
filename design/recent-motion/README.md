# Dessein · 整窗运行态

打开 [Motion.html](../Motion.html)。保留预填的草稿，点下方任一款即播放；也可以自己输入，按 `Return` 优化。运行中可以切换三款，比较的是同一次请求；右侧的停止键、原文和上下文始终在原位。下方选择器只属于评审稿。

右下角的圆键直径 32 px，命中范围 42 px。空稿时禁用，输入后是上箭头，运行中同位换成实心方块；按钮没有可见文字，有悬停提示和读屏名称。点「引用对话」默认展示跨来源最近三条；点击「加载更多」按三条追加，翻页后可预览并引用更早的对话。离线样例共七条。

最近三条里，第二条「访谈周报要能回到原话」是长标题。停在该行 450 ms，标题在原有宽度内以 36 px/s 向左循环；移开即恢复末尾省略。Tab 聚焦该行不必等待，短标题不动。开启「减少动态效果」时保留静态省略与全文提示；也可直接打开摘录读完整标题。

引用后，来源图标、对话标题与 `×` 共用一块胶囊底色。`×` 与标题使用同一系统字体和 12 px 字号，点击区域为 26 × 26 px。点标题查看最近摘录，点 `×` 解除引用，焦点回到原稿。复制结果清空草稿但保留标签，同一次运行中再次唤出即可写下一条新指令。指针横移时整枚标签保持高亮，经过 `×` 时仅字形加深或变亮；键盘焦点单独标明当前操作。

体验摘录的等待反馈：在「引用对话」中点第一条「浮窗回退时，保持上沿不动」。这条示例模拟 1.1 秒的本机读取，超过 300 ms 才在摘录区显示读取反馈。引用后按 `Return`，核对本轮草稿、来源和目的地；点「调整范围」取消一段，再点「预览摘录」即可看到实际将发送的文字。再次按 `Return` 确认。点「重读对话」时保留原预览、暂停发送。HTML 里的记录是静态样例；桌面端每次带引用提交都重读本机记录，整窗光效只用于优化请求。

| 方向 | 窗口怎样表达「正在工作」 | 适合什么时候 |
|---|---|---|
| **潮汐时光** | 两道琥珀色弧光从右下往对角线舒展，周期 6.4 秒，错开 3.2 秒。深色模式减弱文字行附近的光。 | **桌面正式版与预览的默认材质**。整窗表达执行中，按钮只负责停止。 |
| **棱镜巡边** | 从提交位置点亮玻璃，两处冷暖反光沿同一条圆角边缘滑行。每束光从短而亮的同色核心向两端渐隐，中间留给文字。 | 离线对照款，仅用边缘反光表达等待。 |
| **三束合流** | 正文和底栏之间原有的分隔线舒展开，变成三束流线，在右侧汇成一条光线。 | 离线对照款，适合希望等待反馈比巡边更安静时使用。 |

### 交互时序

- **开始**：提交立即变为可停止，浮窗与按钮不变大。连续等待 300 ms 后才让光从提交位置铺开；短请求直接落结果。
- **等待**：光循环，不代表完成比例。仅在运行、窗口打开且页签可见时播放循环；换款只交叉淡化材质。普通模式无需额外状态文案；屏幕阅读器使用现有状态播报。
- **离开或中断**：点窗外保持浮窗可见；在主面板按 `Esc` 隐藏，再通过快捷键或菜单栏唤回。隐藏不等于取消。点「停止」则退出运行态并保留原文与引用；上游返回时直接显示结果，不等动画播完。
- **偏好**：「减少动态效果」使用静态材质和「优化中」；高对比保留文字，强制系统色不绘制光效。

### 设计依据

下列是交互与材质参考。三款构图和参数是 Dessein 的设计，不是作者给 Dessein 的推荐，也不是优化提示词时引用的方法来源。

| 已核对的原作 | 原作解决什么 | 在这里采用什么 |
|---|---|---|
| 枯白啃 · [029 文字溢出](https://vibedesign.tips/029-text-overflow/)；[011 缓动曲线](https://github.com/kubai087/vibedesign-skills/blob/fd0e74ecb1eb8673ec6394800d31c5c69dbb30f8/skills/kubai-design-tips/tips/011-easing-curves.md) | 029 仅对实际被截断的文字提示全文；011 将匀速用于跑马灯等持续运动。 | 最近对话保留原生标题；用行内轮播代替常态浮层，不遮挡相邻条目。 |
| 枯白啃 · [013 冲击波光环](https://github.com/kubai087/vibedesign-skills/blob/fd0e74ecb1eb8673ec6394800d31c5c69dbb30f8/skills/kubai-shockwave-glow/SKILL.md) | 从一次交互的位置发出光环，可在面板范围内传播。原作是触发反馈，不是无限加载。 | 光从操作位置进入等待态；「潮汐」延展成持续的表面反光，字形本身保持清晰。 |
| 枯白啃 · [034 分层波形光](https://github.com/kubai087/vibedesign-skills/blob/fd0e74ecb1eb8673ec6394800d31c5c69dbb30f8/skills/kubai-bento-cards/SKILL.md) | 卡片悬停时，边缘光分深浅层向内流，文字区减弱。 | 「棱镜」用细反光和内散射做出厚度，交互触发从悬停改为请求进行中。 |
| 枯白啃 · [017 等待状态](https://github.com/kubai087/vibedesign-skills/blob/fd0e74ecb1eb8673ec6394800d31c5c69dbb30f8/skills/kubai-loading-states/SKILL.md) | 按等待时长和可知信息选择反馈；一次等待只用一个指示。 | 短请求不闪，长请求可停止。宿主只返回最终结果，因此只表达「运行中」，不模拟分析阶段。 |
| Apple · [Siri 的边缘光](https://www.apple.com/newsroom/2024/06/introducing-apple-intelligence-for-iphone-ipad-and-mac/)；Magic UI · [Border Beam 源码](https://github.com/magicuidesign/magicui/blob/018f7509517f2939767fe324bad94e76f4e49314/apps/www/registry/magicui/border-beam.tsx) | Siri 用屏幕边缘表达激活；Border Beam 沿圆角路径运送局部亮斑。两者都不表示完成进度。 | 把激活的范围缩到当前窗口；只沿原有轮廓行走，不另套一层框。 |
| Raycast · [List：isLoading](https://developers.raycast.com/api-reference/user-interface/list#props)；VS Code · [不定进度条 CSS](https://github.com/microsoft/vscode/blob/19d8695c7850ce9de247e151530a3effdb22649f/src/vs/base/browser/ui/progressbar/progressbar.css) | Raycast 在搜索栏下方显示加载状态；VS Code 用移动光段而非填满长度表达未知时长。 | 「合流」复用贯穿窗口的分隔线，光段有方向、没有终点刻度。 |
| [assistant-ui 的输入框示例](https://github.com/assistant-ui/assistant-ui/blob/89174d11528ad4c55fe1bb469b1454d94fb605ad/apps/docs/components/pages/examples/grok.tsx#L101-L118)；[Open WebUI 的发送按钮](https://github.com/open-webui/open-webui/blob/8f8ff29b4c6e869049ccc915b2d73ab5ff3f03d4/src/lib/components/chat/MessageInput.svelte#L3224-L3250) | 前者将上箭头与停止方块放在同一圆槽，后者使用带无障碍名称的圆形上箭头、空稿禁用。 | 同一位置只保留用户当下可做的动作，等待由玻璃表面表达。 |
| [MUI Chip：移除图标](https://github.com/mui/material-ui/blob/28eadba9ec2899226ecbf4058b8fba1ddeab9e6d/packages/mui-material/src/Chip/Chip.js#L138-L147)与[整枚标签的悬停](https://github.com/mui/material-ui/blob/28eadba9ec2899226ecbf4058b8fba1ddeab9e6d/packages/mui-material/src/Chip/Chip.js#L222-L232)；[Fluent UI：独立移除按钮](https://github.com/microsoft/fluentui/blob/95441fe3a9da5aab6a6bdf21a4418885a20d8818/packages/react-components/react-tags/library/src/components/InteractionTagSecondary/useInteractionTagSecondary.tsx#L29-L61) | MUI 在标签上改变底色、在叉号上改变前景色；Fluent 为移除提供独立的原生按钮。 | 视觉上是一条引用，交互上仍能分别查看和移除。 |

### 复现

在项目根执行 `node design/recent-motion/export.mjs` 生成单文件 HTML（含壁纸、样式和脚本）。`src/motion/WindowFilm.tsx` / `src/motion/window.css` 是桌面和预览共用的潮汐与状态时序；此目录的 `WindowMaterial.tsx` / `material.css` 提供对照款。`preview.tsx` 串联真实编辑器与结果组件，`sample.ts` 提供 7.6 秒、可取消的本地模拟响应。无需联网、密钥或本机对话记录；玻璃是浏览器对原生材质的近似。

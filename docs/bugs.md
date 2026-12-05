# 企鹅壁纸 2 · 已知 Bug 追踪台账

> 本文档**专门记录与跟踪软件缺陷（Bug）**，与新功能路线图 [upgrade-plan.md](upgrade-plan.md) 职责分离：
> - **新功能 / 深化需求** → 走 `docs/upgrade-plan.md`
> - **故障 / 体验缺陷 / 回归问题** → 统一登记在本台账，按优先级修复并在验证后迁入「已修复归档」。

---

## 1. 待修复 Bug 清单

| 编号 | 模块 | 现象描述 | 预期行为 | 发现日期 | 状态 |
|---|---|---|---|---|---|
| **BUG-002** | §3.4A 玻璃收纳盒 | 玻璃收纳盒展开 / 收起动画节奏过快，缺乏从容的弹性过渡与层次感 | 适当放慢展开/收起动画时长与缓动曲线（含子项交错入场），在保证 60fps 流畅度的同时呈现更柔和的玻璃质感 | 2026-12-05 | 🟢 **已编码待验** |
| **BUG-003** | §3.4A 玻璃收纳盒 | 玻璃收纳盒展开后内部列表使用的是系统默认亮色宽滚动条（`ScrollViewer`），与深色毛玻璃界面不搭 | 自定义纤细半透明暗色 / 主题微光滚动条模板（或悬停显隐细滑块），与玻璃收纳盒整体视觉融为一体 | 2026-12-05 | 🟢 **已编码待验** |
| **BUG-004** | §3.4A / §3.4B 清晰度 | 玻璃收纳盒与顶部灵动岛整体 UI 不够清晰、文字与图标偏糊（疑似分辨率偏低或缩放/阴影栅格化发虚） | 在高 DPI 屏下边框、文字与图标均保持锐利高清，无模糊锯齿或离屏位图发虚感 | 2026-12-05 | 🟢 **已编码待验** |
| **BUG-005** | §3.4A / §3.4B UI 交互 | 收纳盒与灵动岛 UI 排版简陋，缺少图 1/图 2 的层次质感；收纳盒一级入口与扇形二级分类联动未按新形态落地 | 对齐参考图重做高质感玻璃 UI：收纳盒一级入口以图标呈现（不用「常用」字样），点击后按屏幕位置灵动选择扇形展开方位展示二级分类，二级分类继续支持 4 种展开动画可选 | 2026-12-05 | 🟢 **已编码待验** |
| **BUG-006** | §3.4B 顶部灵动岛 | 灵动岛目前仅覆盖时间/音乐播控/快捷入口与文件中转搁板，缺少微信等消息通知提醒能力 | 在灵动岛上支持接收并展示微信等系统/应用消息提醒（并支持点击跳转或快速处理、可独立开关） | 2026-12-05 | 🟢 **已编码待验** |

---

## 2. 待修复详情与排查线索

### BUG-002 · 玻璃收纳盒展开 / 收起动画太快

- **用户反馈**：§3.4A 玻璃收纳盒展开与收起动画目前太快，一闪而过，质感偏生硬。
- **排查方向（后续优化参考）**：
  - [DesktopShelfWindows.cs](file:///e:/workspace/penguin-wall2/src/DesktopShelfWindows.cs) 中 `ShelfStageWindow` 当前各模式动画时长集中在 `140ms~260ms`（如收起 `140ms`、`RenderCard` `220ms`、`RenderCenter` `250ms`、`RenderStrip` `220ms`、`RenderRadial` `260ms`）；
  - 可适度拉长展开/收起时值（如 `320ms~420ms`）、优化 `CubicEase` / `QuinticEase` 缓动与图标交错延迟，或评估是否提供速度档位配置。
- **验收判据**：4 种展开动画及收起过渡肉眼观感从容自然、无卡顿掉帧，且连续快速点击切换时状态机不冲突。

### BUG-003 · 玻璃收纳盒滚动条样式与毛玻璃不搭

- **用户反馈**：玻璃收纳盒展开后的内容列表下拉条（滚动条）还是系统默认样式，与玻璃收纳盒整体风格不搭。
- **排查方向（后续优化参考）**：
  - [DesktopShelfWindows.cs](file:///e:/workspace/penguin-wall2/src/DesktopShelfWindows.cs) 中 `RenderStrip`（横向 `ScrollViewer`）与 `BuildWrapGrid` / 网格列表（纵向 `ScrollViewer`）未绑定自定义 `ScrollBar` `ControlTemplate`，沿用了 WPF 默认系统灰白宽滚动条；
  - 需为收纳盒内 `ScrollViewer` / `ScrollBar` 定制纤细无箭头轨道、半透明圆角滑块及悬停高亮（可联动情绪色或白透微光），支持暗色玻璃风格且不影响滚轮/拖拽滚动。
- **验收判据**：展开收纳盒出现溢出滚动时，横/纵滚动条均为纤细半透明玻璃风格，无系统默认灰白轨道与上下箭头块，悬停与拖动手感正常。

### BUG-004 · 玻璃收纳盒与灵动岛 UI 不够清晰（发虚 / 似低分辨率）

- **用户反馈**：收纳盒和灵动岛界面看上去不够清晰、偏模糊（询问是否分辨率低）。
- **排查方向（供定位参考）**：
  - 检查 [DesktopShelfWindows.cs](file:///e:/workspace/penguin-wall2/src/DesktopShelfWindows.cs) 与 [DynamicIslandWindow.cs](file:///e:/workspace/penguin-wall2/src/DynamicIslandWindow.cs) 中外层容器 `Border` 直接挂 `DropShadowEffect` 引发 WPF 整块离屏位图栅格化（易导致子元素文字与 1px 描边在 DPI 缩放下发虚），可将发光描边与文字内容层拆开或配合 `UseLayoutRounding="True"`、`SnapsToDevicePixels="True"`、`TextOptions.TextFormattingMode` / `TextRenderingMode`；
  - 检查 [DesktopShelfIcons.cs](file:///e:/workspace/penguin-wall2/src/DesktopShelfIcons.cs) 中 `SHGetFileInfo` 仅传 `SHGFI_LARGEICON`（32×32 像素），在高 DPI 下放大到 48px+ 卡片会明显发糊，需评估升级至 `SHIL_EXTRALARGE`（48×48）/ `SHIL_JUMBO`（256×256）或按 DPI 取系统大图标并统一 `BitmapScalingMode.HighQuality`；
  - 检查透明层在动画收尾时 `ScaleTransform` / `TranslateTransform` 是否残留非整数像素偏移或微小数缩放未归 `1.0`。
- **验收判据**：100% / 125% / 150%+ DPI 缩放下，收纳盒与灵动岛的文字、1px 渐变玻璃描边、图标与缩略图均锐利清晰，无发虚与马赛克感。

### BUG-005 · 收纳盒与灵动岛 UI 视觉重做（一级图标入口 + 灵动扇形展开 + 4 动画二级分类）

- **用户反馈与参考图规范**：按用户提供的 2 张 UI 参考图（[灵动岛参考图](refs/island-ui-ref.jpg)、[收纳盒扇形展开参考图](refs/shelf-radial-ui-ref.jpg)）优化灵动岛与桌面收纳盒的整体视觉与层级交互：
  1. **桌面玻璃收纳盒（参考图 2）**：
     - **一级入口形态与位置**：一级总入口显示为**图标形态**（带展开角标），**不要显示「常用」文字**；总图标放在**常用图标的最后一个位置**，点击即展开。
     - **点击后扇形展开 + 灵动展开方位**：点击一级入口后，弹出带径向网格与弧线装饰的半透明霓虹描边扇区，扇区内排列各**二级分类**卡片（2×2 缩略图标网格 + 右上角数量黑底徽章 + 底部居中分类名称，如媒体 / 应用 / 文档）；**展开方位必须灵动自适应**（根据一级入口在屏幕上的位置自动朝向屏幕内侧安全象限展开，例如左下角向右上展开、右下角向左上展开、顶部向下方展开，避免被屏幕边缘裁切）。
     - **二级分类动画可选**：点击扇区中的某个二级分类后，该二级分类内容的展开动画保持支持现有的 **4 种可选动画**（`card` 就地玻璃面板 / `center` 居中玻璃展台 / `strip` 条状抽屉拉伸 / `radial` 径向扇形弹出）。
  2. **顶部玻璃灵动岛展开大岛（参考图 1）**：
     - **顶部栏**：左侧方形圆角封面/状态图 + 主副标题，右侧胶囊形播控按钮组（上一首 / 播放暂停 / 下一首）+ 时钟 + `钉` / `×` 按钮；
     - **中间快捷栏**：左侧「显示图标」「控制面板」按钮 + 分隔线 + 横向常用图标条（桌面收纳盒总图标放在**常用图标的最后一个位置**，点击即展开）；
     - **下方文件中转搁板**：独立内嵌深色圆角玻璃框（青蓝→紫渐变微光描边），右上角「拖出全部」「清空」，内部以大尺寸圆角磨砂卡片展示暂存文件（文件类型徽章图标 + 文件名），支持原生拖入与拖出。
- **关联文件（供定位参考）**：
  - [DesktopShelfWindows.cs](file:///e:/workspace/penguin-wall2/src/DesktopShelfWindows.cs)、[DesktopShelfStore.cs](file:///e:/workspace/penguin-wall2/src/DesktopShelfStore.cs)、[DesktopShelf.cs](file:///e:/workspace/penguin-wall2/src/DesktopShelf.cs)
  - [DynamicIslandWindow.cs](file:///e:/workspace/penguin-wall2/src/DynamicIslandWindow.cs)、[DynamicIsland.cs](file:///e:/workspace/penguin-wall2/src/DynamicIsland.cs)
  - [views-desktop-ai.js](file:///e:/workspace/penguin-wall2/ui/js/views-desktop-ai.js)
- **验收判据**：一级入口以图标呈现且无「常用」文案；点击后根据屏幕边缘位置灵动选择扇形展开方位且不裁切；二级分类可正常配置并触发 4 种展开动画；灵动岛与收纳盒视觉层次、渐变描边与搁板卡片排版与参考图风格一致。

### BUG-006 · 顶部灵动岛增加微信等消息提醒功能

- **用户需求**：为顶部灵动岛增加微信等应用的消息提醒功能，新消息到达时在灵动岛胶囊/展开态给出可视化提醒。
- **需求要点与约束**：
  - 支持监听或接入微信等常见桌面应用/Windows 通知消息，并在灵动岛上展示提醒（如应用图标、发送者/摘要预览、未读提示或短暂灵动弹出态）；
  - 需提供独立的开关控制与隐私保护选项（如仅提示未读角标或隐藏正文详情），关闭时不产生额外后台开销；
  - 全屏游戏/锁屏状态仍遵循灵动岛现有自动隐身策略，避免弹窗抢焦点。
- **关联文件（供定位参考）**：
  - [DynamicIsland.cs](file:///e:/workspace/penguin-wall2/src/DynamicIsland.cs)、[DynamicIslandWindow.cs](file:///e:/workspace/penguin-wall2/src/DynamicIslandWindow.cs)、[DynamicIslandStore.cs](file:///e:/workspace/penguin-wall2/src/DynamicIslandStore.cs)
  - [views-desktop-ai.js](file:///e:/workspace/penguin-wall2/ui/js/views-desktop-ai.js)
- **验收判据**：开启消息提醒开关后，微信等目标应用收到新消息时灵动岛能及时给出清晰提醒且不抢占当前前台窗口焦点；关闭开关后零监听、零资源占用。

---

## 3. 已修复归档（近期）

| 编号 | 模块 | 问题描述 | 修复提交 | 状态 |
|---|---|---|---|---|
| **BUG-000a** | 歌词渲染层 | 桌面运行状态下屏幕中央出现连续横向栅栏/拖尾状残影 | `7768b69` | ✅ 已修复 |
| **BUG-000b** | 面板 UI | 主窗口外框右上角/左下角边框线断裂、音乐库内层列表缺圆角、子标签行位置偏上 | `7768b69` | ✅ 已修复 |
| **BUG-000c** | AI 歌词动画排版 | AI 生成歌词动画字号过大（演职员/长行）与超屏裁切问题 | `dae7fad` | ✅ 已修复 |
| **BUG-001** | 弹窗 / 通知层级 | 软件报错弹窗与提示通知被主控制面板遮挡（已通过 `Dialogs.cs` `MB_TOPMOST`/`IWin32Window` 置顶与 Owner 绑定、托盘告警兜底及 `.toast` 高层级修复） | `671c514` | ✅ 已修复 |

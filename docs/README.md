# 文档地图

每份文档各管一件事，不在多份里重复维护同一内容：

| 文档 | 管什么 |
|---|---|
| [README.md](../README.md) | **是什么 / 怎么开发**：项目总览、运行环境、CLI 参数、构建与测试入口 |
| [使用说明.md](../使用说明.md) | **怎么用**：面向内测与普通用户的面板操作、音源导入、歌词与常用 `ini` 说明 |
| [upgrade-plan.md](upgrade-plan.md) | **接下来做什么**：当前活跃路线图 **v4.9**（§3.4.5 音乐平台扫码直连 → §3.5 影视 → §3.6 阅读） |
| [video-player-plan.md](video-player-plan.md) | **影视规格**：§3.5 影视播放器栏目设计规格与企鹅影视源 JSON 规范草案（含共享规则底座与侧边栏自定义） |
| [reader-plan.md](reader-plan.md) | **阅读规格**：§3.6 阅读栏目设计规格与企鹅书源 JSON / Legado 转换规范草案 |
| [rhythm-pet-plan.md](rhythm-pet-plan.md) | **音游与桌宠规格**：§3.7 插件化扩展设计规格（音游引擎底座、`window.penguinRhythm` 协议、企鹅伴侣桌宠与 P1–P3 计划） |
| [bugs.md](bugs.md) | **修什么问题**：已知缺陷（Bug）追踪台账，与新功能路线分离管理 |
| [PLAN.md](../PLAN.md) | **做过什么**：历史里程碑与验收证据表 |
| [HANDOFF.md](../HANDOFF.md) | **为什么这么做**：交接文档——架构决策、踩过的坑与约束清单 |
| [ui-tokens-v2.md](ui-tokens-v2.md) | 视觉规范：M35 UI v2 视觉 token、对比度表与排版规则权威稿 |
| [wallpaper-guide.md](wallpaper-guide.md) / [lyric-renderer-guide.md](lyric-renderer-guide.md) | 两份制作教程（壁纸 / 歌词动画），配套可跑示例在 [samples/](samples/) |
| [tests/README.md](../tests/README.md) | 自动化回归测试套件与防污染规范 |

> **历史归档取回**：旧版升级计划（`docs/upgrade-plan-v3-archived.md`、`docs/plan-v3-archived.md`、`docs/M25-plan.md`）与阶段性过程交接单（`交接单*.md`、`bug-报告*.md`）已从工作树移除，如需追溯可从 git 历史取回：
> ```cmd
> git show d3ff486:docs/upgrade-plan-v3-archived.md
> ```

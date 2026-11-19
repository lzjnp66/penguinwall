# 文档地图

每份文档各管一件事，别在两份里重复维护同一内容：

| 文档 | 管什么 |
|---|---|
| [README.md](../README.md) | **怎么用**：用户手册（安装、控制面板、壁纸与歌词动画的使用入口） |
| [PLAN.md](../PLAN.md) | **做过什么**：里程碑与验收证据表（M0–M30 每行的断言数 / 日志 / 截图 / 回归 / 回滚）+ 当前进展 |
| [HANDOFF.md](../HANDOFF.md) | **为什么这么做**：交接文档——技术决策的原因、踩过的坑、未修复项 |
| [upgrade-plan.md](upgrade-plan.md) | **接下来做什么**：当前路线图 v2.6，剩余顺序 M25 → M22 → M23 → M24 → M29 → M20 |
| [M25-plan.md](M25-plan.md) | 下一个里程碑 M25 的实施方案（函数/行号级现状盘点、C1→C2→C3 划分、10 项设计决策） |
| [plan-v3-archived.md](plan-v3-archived.md) | 历史归档：M0–M14 时代的计划书 v3 原文，逐字未动，不再维护 |
| [wallpaper-guide.md](wallpaper-guide.md) / [lyric-renderer-guide.md](lyric-renderer-guide.md) | 两份制作教程（壁纸 / 歌词动画），配套可跑示例在 [samples/](samples/) |

v1 升级计划（`upgrade-plan-v1-archived.md`）已从工作区删除；upgrade-plan.md 与 M25-plan.md 里的「v1 §X / 行号」引用仍有效，原文从 git 历史取回：`git show 61b2b43:docs/upgrade-plan-v1-archived.md`。
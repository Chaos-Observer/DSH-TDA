# TDA · DSH 任务全景

TDA 是 DeepSeek Harness（DSH）的任务工作区。你可以从一段对话整理出验收标准和任务依赖，在同一张全景图上跟进多个项目，把明确范围内的工作委托给 Agent，最后按任务版本核对成果与证据。

**已装好插件？** 打开 DSH 会话右栏的「TDA 任务全景」，点「体验多任务示例」熟悉界面。示例不写入工作区。想验证真实文件交付，跟着[第一个 CSV 项目](docs/tda-workspace-v2/README.md)操作。

![任务全景的工作概览，来自隔离的 DSH 客户端](docs/tda-workspace-v2/desk-1140.png)

## 按目的查阅

| 我想做什么 | 从这里开始 |
| --- | --- |
| 从源码安装、更新或回退桌面插件 | [桌面接入、验证与备份](docs/tda-workspace-v2/SETUP.md) |
| 在对话里澄清需求、修订计划或申请变更 | [对话工具与项目记忆](docs/tda-workspace-v2/IMPLEMENTATION-STATUS.md) |
| 并行完成几项工作，最后汇总结果 | [多成果项目](docs/tda-workspace-v2/GENERAL-PROJECTS.md) · [调度、复核与暂停](docs/tda-workspace-v2/AUTONOMY.md) |
| 验证数据、文件、Node 测试或外部系统回执 | [执行与核验](docs/tda-workspace-v2/EXECUTION.md) |
| 修改源文件、导出审查包或手动验收 | [工程操作和交付记录](docs/tda-workspace-v2/DELIVERY.md) |
| 查阅设计取舍和后续计划 | [产品规格](docs/tda-workspace-v2/PRODUCT.md) · [路线图](docs/tda-workspace-v2/ROADMAP.md) |

## 运行条件与边界

桌面插件面向 **DSH Desktop 0.3.0-rc.4**，通过 DSH 的客户端扩展点注册右栏。仓库提供源码和本地构建脚本。其他宿主版本需要重新验证。桌面构建号与 Git 提交号独立，每次打包会生成新的构建号。

- **确认范围后再执行。** 保存草稿、建立任务和创建编排准备单都不会启动 Agent。委托后，保持 DSH 运行即可关闭侧栏。宿主退出期间没有后台调度。
- **按证据验收。** 文字引文能帮助定位依据。付款、发布等外部操作需要业务系统提供结果。登记回执本身不会执行这些操作。
- **注意数据与费用。** 模型可能收到任务、标准、前置成果或核验摘要。项目额度与预留用于控制派发，实际扣费以服务商账单为准。工作区记录和导出文件按明文保管。

## 开发与验证

在已安装 Node.js 和 pnpm 的仓库根目录执行。建议使用 Node.js 24，仓库声明的包管理器为 pnpm 12.6.0。完整接入步骤见[安装指南](docs/tda-workspace-v2/SETUP.md)。

```powershell
pnpm install --frozen-lockfile
node scripts/check-tda-monorepo.mjs
node scripts/build-dsh-desktop-bundle.mjs --staging
```

预发布构建输出到 `harness/tda-harness/dist/dsh-tda-harness-staging/`。此命令不会更新已安装的正式插件。

| 目录 | 职责 |
| --- | --- |
| [packages](packages) | 共享内核和测试工具 |
| [plugins](plugins) | 任务池、需求、规划、依赖图、展示等插件 |
| [harness/tda-harness](harness/tda-harness) | DSH 宿主接入、会话桥接、派发、持久化与恢复 |
| [bundles/dsh-tda-harness](bundles/dsh-tda-harness) | 桌面客户端、插件清单和 Cordis 配置 |
| [scripts](scripts) | 构建、隔离回归、备份、审查和本地数据处理 |
| [docs](docs) | [当前工作区指南](docs/tda-workspace-v2/README.md)、历史规格和验证记录 |

[本地验证范围与未验证项](docs/tda-workspace-v2/SETUP.md) · [DSH 适配记录](docs/DSH-0.3适配.md) · [CLI 会话接入](docs/DSH-Harness会话桥接.md)

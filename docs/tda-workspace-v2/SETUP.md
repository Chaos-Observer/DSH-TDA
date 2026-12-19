# DSH 桌面插件安装、诊断与恢复

[仓库首页](../../README.md) · [第一个项目](README.md) · [执行能力与限制](EXECUTION.md)

本文适用于 Windows 上的 DSH Desktop **0.3.0-rc.4** 和本地源码构建。已能打开「任务全景」的用户可直接检查连接。CLI 的命名 profile 和仓库内的旧版 DSH 依赖不用于安装桌面右栏。

## 首次安装

1. 安装与[插件清单](../../bundles/dsh-tda-harness/package.json)匹配的 DSH Desktop。准备 Node.js 24 和 pnpm。仓库要求 Node.js ≥ 22，[根配置](../../package.json)指定 pnpm 12.6.0。以下命令使用 PowerShell，在仓库根目录执行，任一步报错先停止。
2. 安装锁定依赖，验证工作区并构建预发布目录。

```powershell
node --version
pnpm --version
pnpm install --frozen-lockfile
node scripts/check-tda-monorepo.mjs
node scripts/build-dsh-desktop-bundle.mjs --staging
```

3. 首次安装时，确认正式输出路径没有正在使用的旧插件或个人文件。已有安装请先按下文备份。运行以下命令生成正式目录并查看完整路径。

```powershell
node scripts/build-dsh-desktop-bundle.mjs
Resolve-Path -LiteralPath .\harness\tda-harness\dist\dsh-tda-harness-bundle
```

4. 在 DSH Desktop 插件管理器中通过本地 bundle 的链接方式接入上一步的目录，启用插件，检查组件 `tda-harness` 是否运行。保留这个目录，移动仓库后需重新核对链接。不要同时启用两份指向相同端口的插件。
5. 重开 DSH 会话，在右栏找「TDA 任务全景」，进入底部「连接诊断」。确认界面和服务构建号相同、工作区符合预期、写入可用。先试「体验多任务示例」，再用独立目录完成[本地 CSV 交付](README.md)。

[构建脚本](../../scripts/build-dsh-desktop-bundle.mjs)会先清空选中的输出目录。加 `--staging` 写入 `dsh-tda-harness-staging`，省略该参数写入 `dsh-tda-harness-bundle`。两者各自生成构建号。不要跨构建混用 `index.mjs`、`client.mjs`、`package.json` 和 `cordis.patch.yml`。

## 连接诊断

| 现象 | 先检查什么 |
| --- | --- |
| 右栏找不到入口 | 核对 DSH 版本、本地链接目录、四个输出文件和插件启用状态。在会话页面打开右栏，更新后重启 DSH。 |
| 正在重连 | 检查 `tda-harness` 启动日志。默认快照接口为 `http://127.0.0.1:7391/api/snapshot`，桌面操作服务默认使用本机 7392。排查其他 DSH 实例或开发服务占用，避免只改宿主端口造成客户端无法连接。 |
| 能看任务但只读 | 查看「连接诊断」中的服务版本和恢复状态。快照成功仅证明读取可用。保留损坏或待恢复的记录，先离线备份，避免删除日志或重复派发。 |
| 目标列表意外为空 | 检查是否处于示例模式、目标筛选和会话关联，再比对启动日志中的工作区路径。不要立即重建原项目。 |
| 没有模型可选 | 检查 DSH 模型配置、会话在线状态和工作区执行策略。只想核对本地数据时，可以使用全为外部回执并绑定数据统计的计划。 |

只查看本机监听状态可以执行以下命令。端口存在不代表对应进程就是 TDA。

```powershell
Get-NetTCPConnection -State Listen | Where-Object { $_.LocalPort -in 7391,7392 } |
  Select-Object LocalAddress,LocalPort,OwningProcess
```

## 更新、备份与回退

**先区分三处目录。** 插件目录包含四个构建文件。TDA 数据目录保存任务和运行记录。[宿主入口](../../harness/tda-harness/src/cordis-plugin.ts)依次使用配置 `dir`、环境变量 `TDA_WORKSPACE_DIR`、宿主当前目录下的 `.tda`，实际绝对路径看启动日志 `[tda-harness] workspace …`。关联项目目录存放用户文件和归档成果，需要另行备份。

1. 先完成预发布验证。暂停新派发，等在途调用结束并核对预留，退出 DSH 和所有写入同一数据目录的进程。
2. 把正式插件四个文件成组复制到独立的持久目录。另用下列命令备份和验证数据。将尖括号占位符替换为实际绝对路径。新目录的父目录要已存在，目标须为尚不存在且与源目录互不包含的路径。备份含明文，妥善保管。

```powershell
node scripts/tda-workspace-copy.mjs backup "<离线数据目录>" "<新备份目录>"
node scripts/tda-workspace-copy.mjs verify "<备份目录>"
```

3. 更新时重新生成正式目录，重启后按首次安装第 5 步复核。若需回退，先退出宿主，保存当前数据，再成组还原原构建的四个文件。旧版可能无法读取新版记录。
4. 仅在需要恢复数据时，运行下列命令。它会核对备份并生成新目录，不会修改 DSH 当前指向。先离线核对，确认数据与构建兼容后再让宿主使用恢复目录。保留原始数据以便比对。

```powershell
node scripts/tda-workspace-copy.mjs restore "<备份目录>" "<新恢复目录>"
```

## 开发者复验

除全仓检查外，下面两项使用临时目录验证工作树、离线恢复、数据处理与冲突拒绝。工作树检查需要 Git。

```powershell
node scripts/check-tda-maintenance.mjs
node scripts/check-tda-project-worker.mjs
```

下列脚本使用独立依赖目录。将 `$deps` 指向该目录，预先完成 `--staging` 构建。依赖目录需能解析 React 19、React DOM 19、`@deepseek-ai/cordis@4.2.1`，以及 `@deepseek-ai/` 下的 `dsh-agent-loop-testkit`、`dsh-llm`、`dsh-subagent`、`dsh-subagent-spawn-in-process`（均为 0.3.0-rc.4）。界面检查默认使用 Chrome。

```powershell
$deps = '<独立测试依赖目录>'
node scripts/check-tda-native-ui.mjs $deps
node scripts/check-tda-workspace.mjs $deps --staging --native --connected
node scripts/check-tda-dispatch-recovery.mjs $deps --staging
```

[组件检查](../../scripts/check-tda-native-ui.mjs)可使用依赖目录内的 Playwright 或 Codex 运行时，并支持 `TDA_UI_BROWSER` 指定浏览器路径。[工作区集成检查](../../scripts/check-tda-workspace.mjs)直接引用 Windows 用户目录下的 Codex Playwright 运行时并启动 Chrome，普通 Node 环境仅安装项目依赖无法直接运行。该检查使用隔离宿主和本地模型，成功时输出 `PASS local CSV, verified archive, zero model calls`。[派发恢复检查](../../scripts/check-tda-dispatch-recovery.mjs)会在临时数据目录中模拟中断。

## 已验证范围

| 层次 | 证据与限制 |
| --- | --- |
| 源码回归 | [0b65553](https://github.com/Chaos-Observer/DSH-TDA/commit/0b655530767d900065521c6b42fa9069467ae8ce) 对应代码在本地通过 30 个包的类型检查、115 个测试文件、840 项测试，零跳过。独立桌面 UI 类型检查也通过。早期[构建记录](execution-checks.json)的 839 项另加一项写回中断测试，保留其原始统计。 |
| 隔离桌面 | 预发布客户端与 RC4 宿主分别从手动建项和对话草稿进入 CSV 核验，均完成统计、成果文件和清单核对，无模型调用。组件、离线备份恢复、工作树审查、独立数据处理和单项、双项、四项及损坏记录的派发恢复检查均通过。 |
| 正式桌面 | [429c2a48 部署记录](EXECUTION.md)覆盖 Windows 上的插件装载、窗口响应与服务状态。新构建请以实际诊断结果为准。 |
| 仍需实测 | 全新机器从零安装、正式窗口逐项交互、付费模型与真实账单、系统通知送达、第三方业务系统授权、整机断电、连续七天运行及其他宿主版本。 |

[GitHub Actions](../../.github/workflows/ci.yml)当前监听向 `main` 的推送和拉取请求。直接推送 `master` 不会触发该推送规则。

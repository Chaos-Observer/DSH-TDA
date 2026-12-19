# 通过 DSH 会话接入 TDA

第一阶段工作区桥接验证。官方 DSH CLI 0.3.0-rc.4 已在隔离 DSH_HOME/headless profile 中真实启动并装载本地 TDA Harness，证明 CLI 到插件入口和全景服务的路径可用。用户日常 DSH 安装已通过 Desktop 插件管理器接入本地 bundle，当前插件详情显示 tda-harness 运行中。安装来源是本工作区的 link 路径，适合开发验证，不是可迁移的发布包。

## 在指定 profile 中体验

当前仓库工作区可使用 [启动脚本](../scripts/run-dsh-tda.mjs) 创建或复用一个命名 profile。它不会覆盖现有 profile 文件，首次使用时从官方 headless 模板创建 profile，并把工作区 Harness 链接到该 profile；启动时临时叠加 TDA 配置。

~~~powershell
$dshModules = npm root -g
node scripts/run-dsh-tda.mjs $dshModules tda -- "检查当前项目并把下一步建议放进 TDA 收件箱"
~~~

命令需要当前仓库已安装依赖、Node 24+、官方 DSH CLI 全局安装，以及可用的 DSH 模型凭据。tda 是可自行更改的 profile 名称。脚本只对该命名 profile 启动，不会修改其他 profile 的配置。此方式适合本地开发工作区，尚未打包成可从任意机器安装的发布插件。

npm root -g 若指向官方 DSH 包所在的 node_modules 即可。也可以把脚本参数直接设为包含 node_modules 子目录的 npm 前缀。

## 快速复验

```powershell
$prefix = Join-Path ([IO.Path]::GetTempPath()) ('tda-dsh-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $prefix
npm install --prefix $prefix --ignore-scripts --no-fund --no-audit --save-exact '@deepseek-ai/cordis@4.2.1' '@deepseek-ai/dsh-agent-loop-testkit@0.3.0-rc.4'
node --experimental-transform-types scripts/check-dsh-live.mjs $prefix
```

成功时显示 `DSH-LIVE-BRIDGE-OK`。使用真实 DSH Cordis AgentRegistry、AgentLoop 与 session/event 写入。没有模型推理，没有启动用户日常运行的 DSH UI。测试启动真实 Harness 数据目录和回环 HTTP 状态页，并在 finally 清理数据。

## 明确委托语法

向任一 DSH Agent 会话发送：

```text
TDA 收件箱：
- 审查 DSH 兼容性
- 检查任务全景数据链
```

消息须在实际日志中作为 user/message 出现。每行是一个意图分段。系统写入来源会话 ID、DSH 消息 ID、分段号和原文 timeline 引用，收件箱投影不返回原文。普通讨论、assistant 回复与工具回复不入队。重复处理相同来源消息会返回原有草稿 ID。当前不会自动解析任意自然语言，也不会自动触发抽取、审批或 Agent 执行。

## 共享工作区与所有权

connectDshTdaRuntime 将官方 DSH 用户事件桥接到当前 Harness 工作区的 intake.service，并把同一个 runtime.taskPool.tools 通过 ToolsService 注册给 DSH。Agent 写工具从 exec.agent.session.id 解析调用者。全景从该工作区的同一个运行时读取任务与收件箱。桥接需由 DSH 装配宿主显式初始化，日常 DSH 配置尚未接上。dispose 会撤销事件监听及全部工具注册。

真实 RC 验证涵盖两个独立 DSH 会话提交需求、普通聊天不入队、重复事件不重复建档、会话焦点互相独立、全景 API 与收件箱一致，以及 Agent 工具创建真实待批任务。

## 显式落地方式

正常的 DSH launcher 或上层应用必须先实例化一个持久 TDA Harness，再调用 connectDshTdaRuntime(DSH Context, runtime)。桥接会订阅 session/event，给当前 DSH 上下文的 tools 注入九个任务工具，收件箱显示地址由 Harness startServer 返回。宿主退出时调用 bridge.dispose() 和 runtime.dispose()。在一个 DSH 应用内应按规范化工作区 ID 复用单个 runtime，避免为每个 Agent 或 Context 分别打开工作区数据库。现已由最小 profile overlay 接入官方 CLI launcher，配置位于 [cordis-dsh-harness.yml](../profiles/cordis-dsh-harness.yml)。真实 CLI 启动时确认 headless 的 DSH tools 与 system prompt 先于 tda-harness 加载。此次启动使用隔离临时 DSH_HOME 和本地包 junction，没有改动用户日常 profile。模型请求因未设置 API key 未执行。

## 后续门槛

- 真实模型判断任务归属和工作区，歧义时询问用户。
- 明确的批准、抽取及计划执行流程。当前收件箱只入队，需由原 intake 流程显式激活。
- 把已验证的最小 overlay 整理成可复用安装步骤，并验证用户日常 profile 的持久安装与模型回合。
- 对常规会话消息带来提示或入口，但不默认自动建档。
- 多进程共享唯一工作区写入服务与审计恢复。
- 用户主动查看全景的路径与浏览器生命周期集成。

此桥接本身没有授予模型绕过审批的权限，也没有提供写入全景 HTTP API。

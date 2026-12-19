# TDA 对 DSH 0.3 的适配记录

本轮目标版本为 [dsh-v0.3.0-rc.4](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.4)，对应提交 `22a53e17f6b4c38096bfa655da76c46f2f9887b3`。保留仓库的 0.1.7-alpha.2 基线，用隔离安装的官方发布包验证任务池。RC 结果仅覆盖下述路径。

## 复验

在工作区依赖已安装的仓库根目录执行。验证环境为 Node 24.24.0 和 npm 11.6.2。临时目录用于隔离两套 Cordis 依赖。

```powershell
$rcPrefix = Join-Path ([IO.Path]::GetTempPath()) ('tda-dsh-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $rcPrefix
npm install --prefix $rcPrefix --ignore-scripts --no-fund --no-audit --save-exact '@deepseek-ai/cordis@4.2.1' '@deepseek-ai/cordis-plugin-loader@1.2.1' '@deepseek-ai/cordis-plugin-include@1.2.1' '@deepseek-ai/dsh-tools@0.3.0-rc.4' '@deepseek-ai/dsh-tool-registry-native@0.3.0-rc.4' '@deepseek-ai/dsh-agent-loop-testkit@0.3.0-rc.4'
node --experimental-transform-types scripts/check-dsh-rc4.mjs $rcPrefix
```

[验证脚本](../scripts/check-dsh-rc4.mjs) 成功时打印 `DSH-RC4-OK`。只在临时数据目录内写入测试任务，无需模型密钥。

## Harness 会话桥接

[真实 DSH 会话桥接复验](DSH-Harness会话桥接.md) 加装官方 dsh-agent-loop-testkit@0.3.0-rc.4 后通过。两个 Cordis Agent session 实际追加 user/message，指定消息格式产生三个独立排队需求；普通聊天无写入。同一已接收事件再次交给桥接会返回相同草稿 ID。会话独立焦点和 Harness 持有的任务状态同时验证。DSH ToolsService 注册来自同一 Harness taskPool 的九个任务工具，调用后确实产生待批任务，页面快照读取同一工作区。已补充官方 CLI 0.3.0-rc.4 隔离启动验证。CLI 从临时 DSH_HOME 的 headless profile 启动，实际加载本地 tda-harness 插件并启动全景 HTTP 服务；随后在模型请求前因未配置 API 凭据而退出。桌面端 DSH 0.3.0-rc.4 已通过本地 bundle 安装并激活验证。插件详情显示组件“tda-harness”运行中，任务全景 `http://127.0.0.1:7391/` 与 `/api/snapshot` 返回 200。真实模型回合仍未验证。开发工作区启动入口为 [scripts/run-dsh-tda.mjs](../scripts/run-dsh-tda.mjs)，指定 profile 后即可附加启动任务。离线启动检查已固化为 [scripts/check-dsh-cli.mjs](../scripts/check-dsh-cli.mjs)，传入官方 DSH npm 包前缀即可复验。脚本使用临时 DSH_HOME，移除子进程的 API 凭据，确认插件与任务全景服务启动后由凭据保护逻辑退出。

## 运行边界

- 新版 Include 提供 `parseEntryYaml`，`applyEntryPatches` 返回含 `data` 和 `index` 的对象。脚本用新版函数解析 [配置](../profiles/cordis.yml) 的 27 行，选中任务池行，将包名换成本地源码 URL，并注入临时目录。只启动这一行。旧版消费脚本仍针对旧版返回值。
- [入口](../plugins/tda-task-pool/src/index.ts) 默认只提供 `taskPool`。配置 `exposeTools: true` 后才向 Cordis 注入的 `tools` 注册 9 个工具。工具的实际可见性还受宿主所选注册表和预设限制。独立调用需要显式指定 `sessionId`，有 Agent 的调用由 `agent.session.id` 解析。工具面身份固定为 agent，人工批准通过服务调用。
- 脚本运行真实 Loader、Include、ToolsService 和 Native 根注册表。官方 agent-loop-testkit 装配 SystemPrompt、AgentRegistry 与 AgentLoop。通过 ctx.agents.create 创建两个 Agent，验证不同工具可见范围、主会话认领和其他会话编辑、释放、完成被拒绝。脚本验证工具集合、创建、拒绝未批认领与自批、人工批准、认领、卸载清理、重新挂载后读取 JSON 任务及修订号、提交完成。完成调用使用测试证据字符串，未验证外部产物。
- 本轮是同进程重新挂载。入口的审计 sink 仅在内存中计数。完整 DSH 启动、插件版本预检、真实模型回合与最终工具声明、跨进程审计恢复、DSH Storage 和其他 26 个插件仍需单独验证。

## 下一轮验收

1. 以完整 DSH 配置启动模型回合，分别断言允许和禁用工具时的可见清单，检查 CUA 的默认行为。核对模型回合执行记录与会话归属。通过预检后再声明插件版本范围。
2. 让目标状态机持有完成标准与修订号。审计事件持久化后只向会话投影必要摘要。给外部动作分配稳定操作 ID，在动作已生效但回执未落盘时强制停止进程，恢复时先核对结果，无法确认时请求人工处理。
3. 用同一任务跨会话演练需求、审批、规划、执行和验收。缺失或过期证据应阻止目标完成。用回放检查漂移，统计重复副作用次数、恢复成功率、验收通过率和人工介入次数。

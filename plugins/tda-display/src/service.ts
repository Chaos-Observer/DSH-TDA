/**
 * T4.4 · tda-display 服务实现（J1 纯投影 / J2 内嵌只读 HTTP / J4 零交互写 / J7 报告 / J8 安全 / J9 fail-open）。
 */
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { TdaError } from '@tda/kernel';
import {
  AUDIT_TAIL,
  DISPLAY_DEFAULT_PORT,
  DISPLAY_VERSION,
  OBJECTIVE_MAX_CHARS,
  type ApprovalDigestItem,
  type AuditDigestItem,
  type DisplayDeps,
  type DisplayScope,
  type DisplayTaskItem,
  type GoalSummary,
  type StatusDisplayService,
  type StatusReport,
  type StatusSnapshot,
  type TaskCounts,
} from './domain.ts';

// ── 消毒（J8/不变量 5：所有经 markdown 渲染的文本必过 escape） ──

/** HTML/markdown 转义（`<script>` 注入 neutralize；同 T0.5 诊断消毒的展示面对偶）。 */
export const escapeHtml = (text: string): string =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const truncate = (text: string, max: number): string => (text.length <= max ? text : `${text.slice(0, max)}…`);

/** loopback host 白名单（不变量 2：禁 0.0.0.0/公网 IP，fail-loud）。 */
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);
/** DSH's custom renderer origin. Keep local snapshot data unavailable to arbitrary web origins. */
const DSH_APP_ORIGIN = 'dsh-app://app';

import { PAGE_HTML } from './page.ts';

export function createDisplayService(deps: DisplayDeps): StatusDisplayService {
  const clock = deps.now ?? ((): number => Date.now());
  let server: http.Server | undefined;
  let listening = false;
  let boundUrl: string | undefined;
  let boundPort: number | undefined;

  /** 可选 seam 容错读（J9 fail-open：降级记名，不传播）。 */
  const tryRead = <T>(read: () => T, fallback: T | (() => T)): T => {
    try {
      return read();
    } catch {
      // fallback 支持惰性形式（降级记名在 fallback 体内执行）
      return typeof fallback === 'function' ? (fallback as () => T)() : fallback;
    }
  };

  const snapshot = (scope?: DisplayScope): StatusSnapshot => {
    const at = clock();
    const degraded: string[] = [];

    // 视图①：树谱 = T4.3 treeView 原样透传（J3 零复制）
    let spectrum: Record<string, unknown>;
    try {
      spectrum = deps.graph.treeView(scope?.goalId) as Record<string, unknown>;
    } catch (error) {
      degraded.push('graph');
      spectrum = { goals: [], tasks: [], edges: [], truncated: false, degraded: String(error) };
    }

    // 视图②：目标摘要 + 任务计数
    let goalItems: readonly { goalId: string; objective: string; phase: string; stage: string; zone: string; focus: boolean }[] = [];
    try {
      goalItems = deps.goal.list();
    } catch {
      degraded.push('goal');
    }
    let taskItems: readonly DisplayTaskItem[] = [];
    try {
      taskItems = deps.taskPool.list();
    } catch {
      degraded.push('taskPool');
    }
    const tasksOf = (goalId: string): readonly (typeof taskItems)[number][] =>
      taskItems.filter((task) => task.goalId === goalId);
    const goals: GoalSummary[] = goalItems.map((goal) => {
      const own = tasksOf(goal.goalId);
      return {
        goalId: goal.goalId,
        objective: truncate(goal.objective, OBJECTIVE_MAX_CHARS),
        phase: goal.phase,
        stage: goal.stage,
        zone: goal.zone,
        focus: goal.focus,
        taskCount: own.length,
        completedCount: own.filter((task) => task.phase === 'complete').length,
      };
    });
    const todayStart = new Date(at);
    todayStart.setHours(0, 0, 0, 0);
    const counts: TaskCounts = {
      ready: taskItems.filter((task) => task.phase === 'active' && task.stage === 'planning' && !task.proposalPending).length,
      executing: taskItems.filter((task) => task.phase === 'active' && task.stage === 'executing' && !task.proposalPending).length,
      awaitingApproval: taskItems.filter((task) => task.proposalPending).length,
      verifying: taskItems.filter((task) => task.phase === 'active' && task.stage === 'verifying').length,
      blocked: taskItems.filter((task) => task.phase === 'blocked').length,
      completedToday: taskItems.filter((task) => task.phase === 'complete' && task.updatedAt >= todayStart.getTime()).length,
    };

    // 视图③：审批摘要（J8：**剥除 whatToShow.excerpts——原文片段不经 HTTP**）与决策链
    const approvals: ApprovalDigestItem[] = tryRead(
    () =>
        (deps.supervision?.pending() ?? []).map((request) => ({
          approvalId: String(request.approvalId),
          kind: request.kind,
          riskLevel: request.riskLevel,
          subject: truncate(request.subject, OBJECTIVE_MAX_CHARS),
          summary: request.whatToShow.summary,
          riskReasons: [...(request.whatToShow.riskReasons ?? [])],
        })),
      () => {
        // 降级 fallback：supervision 未装配视为空而非故障；装配了但读炸 ⇒ 记名
        if (deps.supervision === undefined) return [];
        degraded.push('supervision');
        return [];
      },
    );
    const recentDecisions: AuditDigestItem[] = tryRead(
    () =>
        (deps.supervision?.events() ?? [])
          .filter((event) => event.kind === 'approved' || event.kind === 'rejected' || event.kind === 'cancelled')
          .slice(-AUDIT_TAIL)
          .map((event) => ({
            at: event.at,
            kind: event.kind,
            ...(event.approvalId !== undefined ? { approvalId: event.approvalId } : {}),
          })),
      [],
    );

    // drift/attention：可选降级
    const drift = deps.drift !== undefined
      ? tryRead(
          () => deps.drift?.trend(scope?.goalId),
          () => {
            degraded.push('drift');
            return undefined;
          },
        )
      : undefined;
    const attention = tryRead(
    () => {
        const status = deps.supervision?.attentionStatus();
        return status === undefined
          ? undefined
          : {
              consumedUnits: status.consumedUnits,
              quotaUnits: status.quotaUnits,
              zone: status.zone,
              pendingCount: status.pendingCount,
            };
      },
      () => {
        // pending 正常返回空 ≠ 降级；attentionStatus 炸才记名（J9 fail-open）
        if (deps.supervision !== undefined) degraded.push('supervision');
        return undefined;
      },
    );

    const inbox = tryRead(
      () => deps.inbox?.().map(({ id, sessionId, createdAt }) => ({ id, sessionId, createdAt })),
      () => { degraded.push('inbox'); return undefined; },
    );
    const focusGoal = goals.find((goal) => goal.focus);

    return {
      at,
      ...(inbox ? { inbox } : {}),
      spectrum,
      // Only project display fields. Never spread task objects into the HTTP snapshot.
      panorama: taskItems.filter(t => scope?.goalId === undefined || t.goalId === scope.goalId).map(t => ({
        id: t.id,
        goalId: t.goalId,
        subject: truncate(t.subject ?? t.id, OBJECTIVE_MAX_CHARS),
        phase: t.phase,
        stage: t.stage,
        proposalPending: t.proposalPending,
        outcome: t.outcome,
        parentTaskId: t.parentTaskId,
        ownerId: t.ownerId,
        blockedBy: [...(t.blockedBy ?? [])],
        blockedReason: t.blockedReason && truncate(t.blockedReason, 240),
        evidence: t.evidence.map(ref => truncate(ref, 160)),
        updatedAt: t.updatedAt,
      })),
      overview: {
        ...(focusGoal !== undefined ? { focusGoal } : {}),
        goals,
        tasks: counts,
        ...(drift !== undefined ? { drift: { band: drift.band, trend: [...drift.trend] } } : {}),
        ...(attention !== undefined ? { attention } : {}),
      },
      approvals,
      audit: { recentDecisions },
      degraded,
    };
  };

  /** J7：markdown 人读报告（全部字段过 escape；落时间线 credential 服务端强制）。 */
  const report = async (scope: DisplayScope, range?: { from?: number; to?: number }): Promise<StatusReport> => {
    const snap = snapshot(scope);
    const lines: string[] = [];
    lines.push(`# TDA 状态报告（${new Date(snap.at).toISOString()}）`);
    lines.push('');
    lines.push(`范围：${scope.goalId ?? '全图'}　版本：${DISPLAY_VERSION}`);
    if (snap.degraded.length > 0) lines.push(`降级数据源：${snap.degraded.map(escapeHtml).join('、')}`);
    lines.push('');
    lines.push('## 目标进展');
    lines.push('');
    lines.push('| 目标 | 阶段 | 区域 | 任务 | 完成 |');
    lines.push('|---|---|---|---|---|');
    for (const goal of snap.overview.goals) {
      lines.push(
        `| ${escapeHtml(goal.objective)} | ${escapeHtml(`${goal.phase} / ${goal.stage}`)} | ${escapeHtml(goal.zone)} | ${goal.taskCount} | ${goal.completedCount} |`,
      );
    }
    lines.push('');
    lines.push('## 任务结果与证据回链');
    lines.push('');
    let evidenceCount = 0;
    for (const task of deps.taskPool.list(scope)) {
      if (task.outcome === undefined) continue;
      evidenceCount += 1;
      const evidence = task.evidence.length > 0 ? task.evidence.map((entry) => escapeHtml(entry)).join('、') : '（无）';
      lines.push(`- ${escapeHtml(task.id)}：${escapeHtml(task.outcome)}（证据：${evidence}）`);
    }
    if (evidenceCount === 0) lines.push('-（无已完成任务）');
    lines.push('');
    lines.push('## 预算与注意力');
    lines.push('');
    const counts = snap.overview.tasks;
    lines.push(
      `任务计数：ready=${counts.ready} executing=${counts.executing} awaitingApproval=${counts.awaitingApproval} verifying=${counts.verifying} blocked=${counts.blocked} completedToday=${counts.completedToday}`,
    );
    if (snap.overview.attention !== undefined) {
      lines.push(
        `注意力：${snap.overview.attention.consumedUnits}/${snap.overview.attention.quotaUnits}（${snap.overview.attention.zone}）`,
      );
    }
    if (snap.overview.drift !== undefined) {
      lines.push(`漂移：${snap.overview.drift.band}（趋势 [${snap.overview.drift.trend.join(', ')}]）`);
    }
    lines.push('');
    lines.push('## 待决审批');
    lines.push('');
    if (snap.approvals.length === 0) {
      lines.push('-（队列为空）');
    } else {
      for (const approval of snap.approvals) {
        lines.push(
          `- ${escapeHtml(approval.approvalId)}［${escapeHtml(approval.kind)}/${escapeHtml(approval.riskLevel)}］${escapeHtml(approval.subject)}：${escapeHtml(approval.summary)}`,
        );
      }
    }
    void range; // v1 报告=当前态快照；区间聚合随 U5 报告分发需求
    const markdown = lines.join('\n');
    // J7：落时间线——credential/source 服务端强制（调用方无法指定）
    await deps.timeline.append(
      { sessionId: deps.schedulerSessionId, actor: 'scheduler', at: clock() },
      { content: markdown, chunkType: 'fact', source: 'harness', credential: 'execution-verified' },
    );
    return markdown;
  };

  const startServer = (opts?: { port?: number; host?: string }): Promise<{ url: string; port: number }> => {
    const host = opts?.host ?? '127.0.0.1';
    // 不变量 2：非 loopback 一律拒绝（fail-loud，禁 0.0.0.0/公网 IP）
    if (!LOOPBACK_HOSTS.has(host)) {
      throw new TdaError('DISPLAY_NON_LOOPBACK', `display 只允许绑定 loopback（拒绝 ${host}；0.0.0.0/公网 IP 是网络暴露面）`);
    }
    if (server !== undefined && listening) {
      return Promise.resolve({ url: boundUrl ?? `http://${host}:${boundPort}`, port: boundPort ?? 0 });
    }
    const handler = (request: http.IncomingMessage, response: http.ServerResponse): void => {
      try {
        const url = new URL(request.url ?? '/', `http://${host}`);
        const origin = request.headers.origin;
        const corsHeaders = origin === DSH_APP_ORIGIN ? { 'Access-Control-Allow-Origin': DSH_APP_ORIGIN, Vary: 'Origin' } : {};
        // 不变量 3：方法白名单（非 GET 一律 405，禁写路由）
        if (request.method !== 'GET') {
          response.writeHead(405, { Allow: 'GET', 'Cache-Control': 'no-store', ...corsHeaders }).end();
          return;
        }
        const json = (body: unknown, status = 200): void => {
          response
            .writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...corsHeaders })
            .end(JSON.stringify(body));
        };
        switch (url.pathname) {
          case '/':
            response
              .writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
              .end(PAGE_HTML);
            return;
          case '/api/snapshot':
            json(snapshot(url.searchParams.get('scope') !== undefined ? { goalId: url.searchParams.get('scope') ?? undefined } : undefined));
            return;
          case '/api/report':
            void report({})
              .then((markdown) => {
                response
                  .writeHead(200, { 'Content-Type': 'text/markdown; charset=utf-8', 'Cache-Control': 'no-store' })
                  .end(markdown);
              })
              .catch(() => {
                // J9 fail-open：聚合失败返回 500 但服务存活
                response.writeHead(500, { 'Cache-Control': 'no-store', ...corsHeaders }).end();
              });
            return;
          case '/api/export/dot':
            response
              .writeHead(200, { 'Content-Type': 'text/vnd.graphviz; charset=utf-8', 'Cache-Control': 'no-store', ...corsHeaders })
              .end(deps.graph.export('dot'));
            return;
          case '/api/export/json':
            response
              .writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...corsHeaders })
              .end(deps.graph.export('json'));
            return;
          case '/api/health':
            json({ ok: true, at: clock(), version: DISPLAY_VERSION });
            return;
          default:
            // 路由表白名单外一律 404
            response.writeHead(404, { 'Cache-Control': 'no-store', ...corsHeaders }).end();
            return;
        }
      } catch {
        // J9：handler 内任何异常不击穿进程
        try {
          response.writeHead(500, { 'Cache-Control': 'no-store' }).end();
        } catch {
          /* 响应已发送 */
        }
      }
    };
    return new Promise((resolve, reject) => {
      const created = http.createServer(handler);
      created.on('error', (error) => reject(error));
      created.listen(opts?.port ?? DISPLAY_DEFAULT_PORT, host, () => {
        const address = created.address() as AddressInfo;
        server = created;
        listening = true;
        boundPort = address.port;
        boundUrl = `http://${host}:${address.port}`;
        resolve({ url: boundUrl, port: address.port });
      });
    });
  };

  const stopServer = async (): Promise<void> => {
    if (server === undefined) return;
    const closing = server;
    server = undefined;
    listening = false;
    boundUrl = undefined;
    boundPort = undefined;
    await new Promise<void>((resolve) => closing.close(() => resolve()));
  };

  return {
    async initialize() {
      void snapshot(); // 预热（并尽早暴露聚合面问题）
    },
    startServer,
    stopServer,
    snapshot,
    report,
    serverStatus: () => ({
      listening,
      ...(boundUrl !== undefined ? { url: boundUrl } : {}),
      ...(boundPort !== undefined ? { port: boundPort } : {}),
    }),
    async dispose() {
      await stopServer();
    },
  };
}

export { PAGE_HTML };

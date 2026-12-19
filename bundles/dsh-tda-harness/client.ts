import {Milestone,scheduleStyle} from './schedule.ts'
import {Navigation,Finder,remember,resume,navStyle,type View} from './navigation.ts'
import {initialDesk,projectLabel} from './overview-domain.ts'
import {monitorNotices} from './desktop-notifications.ts'
import {RecentWork,useRecentTasks,recentStyle} from './recent-work.ts'
import {SourcePanel,sourceStyle} from './source-panel.ts'
import { Notices, noticesStyle } from './notices.ts'
import {
  createElement as h,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'

import type { StatusSnapshot as Snapshot } from '../../plugins/tda-display/src/domain.ts'
import { GoalRail, RunLog, expandedStyle } from './expanded.ts'
import { remainingChain } from './work-activity.ts'
import { Brief, briefStyle } from './brief.ts'
import { ProjectConnect } from './project-connect.ts'
import { ChangeReview, changeStyle } from './change-review.ts'
import type { ChangeView, ProjectNotice, ProjectLink } from './project-domain.ts'
import { Conversation, conversationStyle } from './conversation.ts'
import { Artifacts, artifactStyle } from './artifacts.ts'
import { Connection, healthStyle } from './connection.ts'
import { buildId } from './build.ts'
import { Delivery } from './delivery.ts'
import { type ManualTask as Task, Composer, Controls, endpoint, useSubmit, type Objective } from './workflow.ts'
import { Orchestration, orchestrationStyle } from './orchestration.ts'
import type { OrchestrationSnapshot } from './orchestration-domain.ts'
import { Overview, PlanEditor, homeStyle, type PlanSource } from './overview.ts'
import { TaskMap } from './task-map.ts'
import { exampleSnapshot } from './example.ts'

const TAB_ID = 'tda-task-panorama'
const SNAPSHOT_URL = 'http://127.0.0.1:7391/api/snapshot'


const colors = {
  bg: 'var(--dsh-color-bg-secondary, #f4f6f8)',
  surface: 'var(--dsh-color-bg-primary, #fff)',
  ink: 'var(--dsh-color-text-primary, #18222e)',
  muted: 'var(--dsh-color-text-secondary, #606f83)',
  line: 'var(--dsh-color-border, #e7ebf0)',
  accent: '#246bdb',
}

const statusText: Record<string, string> = {
  blocked: '阻塞',
  complete: '已完成',
  active: '进行中',
  executing: '执行中',
  planning: '待执行',
  verifying: '验证中',
  paused: '已暂停',
}

function baseStatus(task: Task): { label: string; tone: string } {
  if (task.phase === 'paused') return { label: '已暂停', tone: 'gray' }
  if (task.proposalPending) return { label: '待审批', tone: 'amber' }
  if (task.phase === 'blocked') return { label: '阻塞', tone: 'red' }
  if (task.phase === 'complete') return { label: task.outcome === 'failed' ? '失败' : '已完成', tone: task.outcome === 'failed' ? 'red' : 'green' }
  if (task.stage === 'waiting') return { label: '等待中', tone: 'amber' }
  if (task.stage === 'verifying') return { label: '验证中', tone: 'violet' }
  if (task.stage === 'executing') return { label: '执行中', tone: 'blue' }
  return { label: statusText[task.stage] ?? '待执行', tone: 'gray' }
}

function Glyph({ name, size = 16 }: { name: string; size?: number }): ReactNode {
  const paths: Record<string, string> = {
    owners: 'M9 6a3 3 0 11-6 0 3 3 0 016 0M1 15a5 5 0 0110 0M12 4a3 3 0 010 5M13 11a4 4 0 014 4',
    target: 'M16 9a7 7 0 11-14 0 7 7 0 0114 0M12 9a3 3 0 11-6 0 3 3 0 016 0',
    grid: 'M3 3h4v4H3z M11 3h4v4h-4z M3 11h4v4H3z M11 11h4v4h-4z',
    link: 'M6.5 9.5l3-3m-5 6H4a3 3 0 010-6h3m2-2h3a3 3 0 010 6h-1',
    inbox: 'M3 4h10l2 5v5H3V4zm0 5h3l1 2h4l1-2h3',
    shield: 'M9 2l6 2v4c0 4-2.5 6.5-6 8-3.5-1.5-6-4-6-8V4l6-2zm-3 7l2 2 4-4',
    refresh: 'M14 5v4h-4M4 11v4h4M5 6a5 5 0 018-1l1 1M4 11l1 1a5 5 0 008-1',
    search: 'M11.5 11.5L15 15M12 7a5 5 0 11-10 0 5 5 0 0110 0z',
    chevron: 'M6 3l6 5-6 5',
  }
  return h('svg', { width: size, height: size, viewBox: '0 0 18 18', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, h('path', { d: paths[name] ?? paths.grid }))
}

function Pill({ children, tone = 'gray' }: { children: ReactNode; tone?: string }): ReactNode {
  return h('span', { className: `tda-pill tda-${tone}` }, children)
}

import { workspaceStyle } from './workspace-style.ts'

export function PanoramaPanel(): ReactNode {
  const shell = useRef<HTMLDivElement>(null)
  const [finding,find]=useState(false)
  const [expanded, expand] = useState(false)
  const [log, toggleLog] = useState(true)
  const [longest, setLongest] = useState(false)
  const resize = () => {
    const el = shell.current
    if (!el) return
    if (el.matches(':popover-open')) {
      el.hidePopover()
      el.removeAttribute('popover')
      expand(false)
    } else {
      el.setAttribute('popover', 'manual')
      el.showPopover()
      expand(true)
    }
  }
  const [scope, setScope] = useState('')
  const currentScope = useRef(scope)
  currentScope.current = scope
  const [planOpen, editPlan] = useState(false)
  const [project, setProject] = useState<{ changes: ChangeView[]; links: ProjectLink[]; notices?:ProjectNotice[]; healthy: boolean }>({ changes: [], links: [], healthy: true })
  const [discussions, setDiscussions] = useState<{id:string;title:string;count:number;version?:number;questions?:number}[]>([])
  const [planSource, setPlanSource] = useState<PlanSource | undefined>()
  const [key, connect] = useState('')
  const [orchestration, setOrchestration] = useState<OrchestrationSnapshot | null>(null)
  const [planExecution, setPlanExecution] = useState<'manual' | 'agents'>('manual')
  const [hostBuild, setHostBuild] = useState('')
  const [health, inspectHost] = useState(false)
  const [recovery, setRecovery] = useState(false)
  const [legacy, setLegacy] = useState(false)
  const [previewKey, setPreviewKey] = useState('')
  const [composing, compose] = useState(false)
  const [demo, setDemo] = useState<Snapshot | null>(null)
  const changes = demo ? [] : project.changes
  const [live, setSnapshot] = useState<Snapshot | null>(null)
  const [error, setError] = useState('')
  const [showMap, setShowMap] = useState(true)
  const [view, setView] = useState<View>('home')
  const deskMemory=useMemo(()=>scope&&!demo&&live?resume(scope,live.overview.goals,live.panorama)?.desk??initialDesk():initialDesk(),[scope,!!demo])
  const [query, setQuery] = useState('')
  const [selectedGoal, setSelectedGoal] = useState('')
  const [runFocus, focusRun] = useState('')
  const [selectedTask, setSelectedTask] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [revision, reload] = useState(0)
  const [busy, setBusy] = useState(true)
  const { pending, submit, message, report } = useSubmit(legacy || demo || error ? '' : key, () => reload(n => n + 1), scope)
  const writable = !!key && !demo && !error && !legacy
  useEffect(()=>{
    if(!scope||demo||legacy||!live||error)return
    const location={view,goal:selectedGoal,task:selectedTask,query,filter:statusFilter,run:runFocus,map:showMap}
    const save=()=>remember(scope,location,deskMemory)
    save()
    window.addEventListener('pagehide',save)
    return ()=>{save();window.removeEventListener('pagehide',save)}
  },[scope,!!demo,legacy,!!live,error,view,selectedGoal,selectedTask,query,statusFilter,runFocus,showMap,deskMemory])
  const snapshot = demo ?? live
  const selectProject = (id:string) => {
    if (id === selectedGoal) return
    focusRun(''); setLongest(false); setQuery(''); setStatusFilter('all')
    setSelectedTask(''); setSelectedGoal(id)
  }
  const clearFilters = () => { focusRun(''); setLongest(false); setQuery(''); setSelectedGoal(''); setStatusFilter('all') }
  const switchMode = () => {
    clearFilters()
    compose(false)
    report('')
    setShowMap(true)
    setDemo(demo ? null : exampleSnapshot(Date.now()))
    setSelectedTask('')
    editPlan(false)
    setView('home')
  }

  useEffect(() => {
    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const load = async (): Promise<void> => {
      let delay = 5000
      try {
        let next: Snapshot
        let nextKey = ''
        let nextBuild = ''
        let nextRecovery = false
        let nextProject: typeof project = { changes: [], links: [], healthy: true }
        let nextDiscussions: typeof discussions = []
        let nextLegacy = false
        let nextScope = ''
        let nextPreviewKey = ''
        let nextOrchestration: OrchestrationSnapshot | null = null
        try {
          const response = await fetch(endpoint, { cache: 'no-store', signal: AbortSignal.timeout(3500) })
          if (!response.ok) throw new Error()
          const data = await response.json()
          if (!Array.isArray(data.snapshot?.panorama)) throw new Error()
          if (data.projectVersion === 1 && Array.isArray(data.changes) && Array.isArray(data.projectLinks)) {
            nextProject = { changes: data.changes, links: data.projectLinks, notices:Array.isArray(data.notices)?data.notices:[], healthy: data.changesHealthy === true }
          }
          if (Array.isArray(data.discussionPlans)) nextDiscussions = data.discussionPlans
          nextBuild = typeof data.build === 'string' ? data.build : ''
          nextRecovery = data.pendingRecovery === true
          nextLegacy = data.workspaceVersion !== 2 || nextBuild !== buildId
          next = data.snapshot
          if (data.orchestration?.version === 1 && Array.isArray(data.orchestration.plans)) nextOrchestration = data.orchestration
          nextKey = data.actionsReady === false || typeof data.key !== 'string' ? '' : data.key
          if (data.planVersion === 1 && typeof data.scope === 'string') nextScope = data.scope
          if (!nextLegacy && nextScope && data.agentPreviewVersion === 1 && typeof data.key === 'string') nextPreviewKey = data.key
        } catch {
          const response = await fetch(SNAPSHOT_URL, { cache: 'no-store', signal: AbortSignal.timeout(6000) })
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          next = await response.json() as Snapshot
        }
        if (active) {
          if ((nextKey || nextScope) && nextScope !== scope) {
            const prior=!scope&&!nextLegacy?resume(nextScope,next.overview.goals,next.panorama)?.location:undefined
            setScope(nextScope)
            find(false)
            setPlanSource(undefined)
            clearFilters()
            setSelectedTask('')
            editPlan(false)
            compose(false)
            setView(prior?.view??'home')
            if(prior){
              setSelectedGoal(prior.goal);setSelectedTask(prior.task);focusRun(prior.run)
              setQuery(prior.query);setStatusFilter(prior.filter);setShowMap(prior.map)
            }
          }
          setHostBuild(nextBuild)
          setRecovery(nextRecovery)
          setProject(nextProject)
          setDiscussions(nextDiscussions)
          setLegacy(nextLegacy)
          connect(nextKey)
          setPreviewKey(nextPreviewKey)
          setSnapshot(next)
          if (nextOrchestration?.plans.some(p => p.delegation?.state==='active'||p.runs?.some(r => r.state === 'running'))) delay = 1000
          setOrchestration(nextOrchestration)
          setError('')
        }
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : '无法连接到 TDA 服务')
      } finally {
        if (active) {
          setBusy(false)
          timer = setTimeout(load, delay)
        }
      }
    }
    void load()
    return () => { active = false; if (timer !== undefined) clearTimeout(timer) }
  }, [revision, scope])

  const allTasks: readonly Task[] = useMemo(() => (snapshot?.panorama ?? []).map(t => t.ownerId === 'tda-desktop-human' ? { ...t, ownerId: '本人跟进' } : t), [snapshot])
  const tasks = allTasks.filter(t => t.proposalStatus !== 'rejected')
  const working = new Map<string, string>()
  const awaiting = new Map<string, string>()
  if (!demo) for (const plan of orchestration?.plans ?? []) {
    if (plan.status !== 'prepared') continue
    for (const run of plan.runs ?? []) {
      if (run.state === 'running') working.set(run.taskId, plan.id)
      if (run.state === 'ready' && plan.inputs?.some(i => i.hash === run.inputHash)) awaiting.set(run.taskId, plan.id)
    }
  }
  const collaboration = (id: string) => working.has(id) ? '协作中' : awaiting.has(id) ? '待核对' : ''
  const openRun = (task: Task, id?: string) => {
    const planId = working.get(task.id) ?? awaiting.get(task.id)
    const run = orchestration?.plans.find(p => p.id === planId)?.runs?.slice().reverse().find(r =>
      r.taskId === task.id && (working.has(task.id) ? r.state === 'running' : r.state === 'ready'))
    clearFilters(); focusRun(id ?? run?.id ?? ''); setSelectedGoal(task.goalId); setSelectedTask(task.id); setView('orchestration')
  }
  const proposals = tasks.filter(t => t.proposalPending)
  const sourceGoals:readonly Objective[]=snapshot?.overview.goals??[]
  const goals=useMemo(()=>sourceGoals.map(g=>({...g,objective:projectLabel(g,sourceGoals)})),[sourceGoals])
  const dependencyTasks = selectedGoal ? tasks.filter(task => task.goalId === selectedGoal) : tasks
  const chain = remainingChain(dependencyTasks)
  const isolateChain = view === 'dependencies' && longest && showMap && chain.length > 0
  const activeTask = dependencyTasks.find(task => task.id === selectedTask)
  const selected = isolateChain && !chain.includes(selectedTask) ? dependencyTasks.find(t => t.id === chain[0]) : activeTask ??
    (view === 'dependencies' ? dependencyTasks.find(task => task.blockedBy?.length) ?? dependencyTasks[0] : undefined)
  const recent=useRecentTasks(!demo&&!legacy&&!error&&live?scope:'',
    !planOpen&&!composing&&['tasks','board','owners','dependencies','orchestration'].includes(view)?activeTask:undefined)
  const goalById = useMemo(() => new Map(goals.map(goal => [goal.goalId, goal])), [goals])
  const taskById = useMemo(() => new Map(tasks.map(task => [task.id, task])), [tasks])
  const waiting = (t: Task) => t.blockedBy?.some(id => taskById.get(id)?.outcome !== 'success') ?? false
  const statusOf = (t: Task) => collaboration(t.id)
    ? { label: collaboration(t.id), tone: working.has(t.id) ? 'blue' : 'violet' } : t.phase === 'active' && !t.proposalPending && goalById.get(t.goalId)?.phase !== 'active'
    ? { label: '目标暂停', tone: 'gray' } : t.phase === 'active' && !t.proposalPending && waiting(t)
    ? { label: '等待前置', tone: 'amber' } : baseStatus(t)
  const scoped = tasks.filter(task => {
    if (selectedGoal && task.goalId !== selectedGoal) return false
    const needle = query.trim().toLowerCase()
    if (!needle) return true
    const goal = goalById.get(task.goalId)?.objective ?? task.goalId
    return `${task.subject ?? ''} ${task.id} ${task.ownerId ?? ''} ${goal} ${task.goalId}`.toLowerCase().includes(needle)
  })
  const filteredTasks = scoped.filter(task => statusFilter === 'all' || statusOf(task).label === statusFilter)
  const byOwner = view === 'owners'
  const detailVisible = selected && (view === 'dependencies' || filteredTasks.includes(selected))
  const grouped = new Map<string, Task[]>()
  for (const task of filteredTasks) {
    const key = byOwner ? task.ownerId ?? '' : task.goalId
    const group = grouped.get(key) ?? []
    group.push(task)
    grouped.set(key, group)
  }

  const tabs: { id: View; label: string; icon: string; count?: number }[] = [
    { id: 'home', label: '概览', icon: 'target' },
    { id: 'board', label: '看板', icon: 'grid' },
    { id: 'tasks', label: '目标', icon: 'target', count: goals.length },
    { id: 'dependencies', label: '依赖图', icon: 'link' },
    { id: 'owners', label: '分工', icon: 'owners' },
    { id: 'orchestration', label: '编排', icon: 'owners', count: demo ? 0 : orchestration?.plans.filter(p => p.status === 'prepared').length ?? 0 },
    { id: 'inbox', label: '收件箱', icon: 'inbox', count: snapshot?.inbox?.length ?? 0 },
    { id: 'artifacts', label: '成果', icon: 'inbox' },
    { id: 'approvals', label: '决策', icon: 'shield', count: (snapshot?.approvals.length ?? 0) + proposals.length + changes.length },
  ]

  const renderTaskCard = (task: Task): ReactNode => {
    const status = statusOf(task)
    const goal = goalById.get(task.goalId)
    const isSelected = selectedTask === task.id
    return h('button', {
      key: task.id,
      type: 'button',
      className: `tda-task-card${isSelected ? ' is-selected' : ''}`,
      'aria-pressed': isSelected,
      onClick: () => setSelectedTask(isSelected ? '' : task.id),
    },
    h('span', { className: 'tda-task-main' },
      h('span', { className: 'tda-task-title' }, task.subject ?? task.id),
      h('span', { className: 'tda-task-subtitle' }, goal?.objective ?? task.goalId),
      h('span', { className: 'tda-task-meta' },
        h(Pill, { tone: status.tone, children: status.label }),
        task.ownerId ? h('span', { className: 'tda-owner' }, '会话 ', task.ownerId) : null,
        task.blockedBy?.length ? h('span', { className: 'tda-owner' }, `${task.blockedBy.length} 项前置`) : null,
      ),
    ),
    h(Glyph, { name: 'chevron', size: 15 }))
  }

  const lanes = [
    { title: '待处理', color: '#d27932', match: ['待核对','目标暂停','待审批','阻塞','已暂停','验证中','失败','等待中','等待前置'] },
    { title: '可开始', color: '#6883a6', match: ['待执行'] },
    { title: '进行中', color: '#3673ce', match: ['协作中','执行中','进行中'] },
    { title: '已完成', color: '#259577', match: ['已完成'] },
  ]
  const board = () => h('div', { className: 'tda-board' }, ...lanes.map(lane => {
    const items = filteredTasks.filter(task => lane.match.includes(statusOf(task).label))
    return h('section', { key: lane.title, className: 'tda-lane-box' },
      h('div', { className: 'tda-lane-cap' }, h('i', { style: { background: lane.color } }),
        h('strong', null, lane.title), h('span', null, items.length)),
      ...items.map(renderTaskCard),
      !items.length ? h('div', { className: 'tda-quiet' }, lane.title === '待处理' ? '暂无需要处理的事项' : '暂无任务') : null)
  }))
  const renderTasks = (): ReactNode => h('div', { className: 'tda-content' },
    h('div', { className: 'tda-toolbar' },
      h('div', { className: 'tda-search' }, h(Glyph, { name: 'search', size: 15 }), h('input', {
        value: query, onChange: (event: { target: { value: string } }) => setQuery(event.target.value), placeholder: '搜索任务、目标或会话', 'aria-label': '搜索任务',
      })),
      h('select', { value: selectedGoal, onChange: (event: { target: { value: string } }) => { selectProject(event.target.value) }, 'aria-label': '筛选目标' },
        h('option', { value: '' }, '全部目标'), ...goals.map(goal => h('option', { key: goal.goalId, value: goal.goalId }, goal.objective))),
    ),
    selectedGoal && goalById.has(selectedGoal) && !byOwner && writable && project.healthy ? h(Brief, {
      key:scope+selectedGoal, goalId:selectedGoal, submit, pending, openBudget:()=>{
        focusRun('');setSelectedTask('');setView('orchestration')
      }, inspect:(id,state)=>{
        const task=taskById.get(id)
        if (!task) return
        if (state==='待决策') { setView('approvals'); return }
        if (collaboration(id)) return openRun(task)
        setSelectedTask(id);setStatusFilter('all');setQuery('')
      } }) : null,
    selectedGoal && goalById.has(selectedGoal) && !byOwner && writable && project.healthy ? h(ProjectConnect, {
      key: selectedGoal, goal: goalById.get(selectedGoal)!, links: project.links.filter(l => l.goalId === selectedGoal), submit, pending }) : null,
    writable&&!byOwner&&project.healthy&&goalById.get(selectedGoal)?.phase==='active'?h(Milestone,{
      key:JSON.stringify([scope,selectedGoal,goalById.get(selectedGoal)?.schedule?.revision]),goal:goalById.get(selectedGoal)!,submit,pending}):null,
    selectedGoal && goalById.has(selectedGoal) && !byOwner ? h(Delivery, {
      key: scope+selectedGoal + goalById.get(selectedGoal)?.manifest + goalById.get(selectedGoal)?.revision,
      scope:demo?'':scope,goal: goalById.get(selectedGoal)!, tasks, writable, pending, submit,
      inspect: id => { setQuery(''); setStatusFilter('all'); setSelectedTask(id) },
    }) : null,
    view !== 'board' ? h('div', { className: 'tda-filter-row' },
      ...['all', ...new Set(scoped.map(task => statusOf(task).label)), ...(statusFilter === 'all' || scoped.some(task => statusOf(task).label === statusFilter) ? [] : [statusFilter])].map(filter => h('button', {
        key: filter, type: 'button', className: `tda-filter${statusFilter === filter ? ' active' : ''}`, onClick: () => setStatusFilter(filter),
      }, filter === 'all' ? `全部 ${scoped.length}` : `${filter} ${scoped.filter(task => statusOf(task).label === filter).length}`)),
    ) : null,
    byOwner ? h('div', { className: 'tda-section-caption' }, '按负责会话分组 · 进度仅统计筛选结果') : null,
    filteredTasks.length === 0
      ? h('div', { className: 'tda-empty' }, h('span', { className: 'tda-empty-icon' }, '⌕'), h('strong', null, tasks.length ? '没有匹配的任务' : '还没有任务'), h('button', { type: 'button', className: 'tda-action', onClick: clearFilters }, '清除筛选'))
      : view === 'board' ? board() : h('div', { className: 'tda-groups' }, ...[...grouped.entries()].map(([goalId, items]) => {
        const goal = byOwner ? undefined : goalById.get(goalId)
        const done = (goal ? tasks.filter(t => t.goalId === goalId) : items).filter(task => statusOf(task).label === '已完成').length
        const total = goal ? tasks.filter(t => t.goalId === goalId).length : items.length
        return h('section', { className: 'tda-goal-group', key: goalId },
          h('div', { className: 'tda-goal-head' },
            h('div', { className: 'tda-goal-mark' }, byOwner ? h(Glyph, { name: 'owners' }) : goal?.focus ? '✦' : '◎'),
            h('div', { className: 'tda-goal-copy' }, h('strong', null, (byOwner ? goalId || '未分配' : goal?.objective ?? goalId)), h('span', null, `${done}/${total} 项完成`)),
            h('span', { className: 'tda-progress' }, `${total ? Math.round(done / total * 100) : 0}%`)),
          h('div', { className: 'tda-progress-track' }, h('span', { style: { width: `${total ? Math.min(100, done / total * 100) : 0}%` } })),
          h('div', { className: 'tda-task-list' }, ...items.map(renderTaskCard)),
        )
      })),
  )

  const renderDetail = (): ReactNode => {
    if (!selected) return null
    const status = statusOf(selected)
    const predecessors = selected.blockedBy ?? []
    const children = tasks.filter(task => task.parentTaskId === selected.id)
    const dependents = tasks.filter(task => task.blockedBy?.includes(selected.id))
    return h('div', { className: 'tda-detail' },
      h('div', { className: 'tda-detail-kicker' }, h(Pill, { tone: status.tone, children: status.label }), h('span', null, selected.id)),
      h('h2', null, selected.subject ?? selected.id),
      !demo && project.links.some(l => !l.manual && l.goalId === selected.goalId) ? h('p', { style: { overflowWrap:'anywhere',userSelect:'text' } },
        '来源会话 · ' + project.links.find(l => !l.manual && l.goalId === selected.goalId)?.sessionId) : null,
      changes.some(r => r.taskId === selected.id) ? h('button', { className: 'tda-preview', onClick: () => setView('approvals') }, '核对对话变更') : null,
      h('p', { className: 'tda-detail-goal' }, goalById.get(selected.goalId)?.objective ?? selected.goalId),
      ...(goalById.get(selected.goalId)?.criteria ?? []).map((item, index) => h('p', { key: index, className: 'tda-standard' }, '验收标准 · ', item)),
      selected.description ? h('p', { className: 'tda-record' }, selected.description) : null,
      selected.progress ? h('div', { className: 'tda-detail-section' }, h('h3', null, '工作记录'), h('p', { className: 'tda-record' }, selected.progress)) : null,
      collaboration(selected.id) ? h('div', { className: 'tda-controls' }, h('button', {
        type: 'button', className: 'tda-action', onClick: () => openRun(selected),
      }, working.has(selected.id) ? '查看运行与停止' : '核对协作结果')) : null,
      writable && !working.has(selected.id) && goalById.get(selected.goalId)?.phase === 'active' ? h(Controls, { scope,downstream:dependents.filter(t=>t.phase!=='complete').length, legacy, task: selected, pending, submit, waiting: waiting(selected), key: selected.id + selected.phase + selected.stage + selected.revision }) : null,
      writable && !legacy && !demo && !working.has(selected.id) ? h(SourcePanel,{key:scope+selected.id+selected.revision,task:selected,submit,pending}):null,
      selected.blockedReason ? h('div', { className: 'tda-alert' }, '需要关注', h('p', null, selected.blockedReason)) : null,
      h('div', { className: 'tda-detail-section' }, h('h3', null, '执行信息'),
        h('div', { className: 'tda-info-row' }, h('span', null, '负责会话'), h('strong', null, selected.ownerId ?? '未分配')),
        h('div', { className: 'tda-info-row' }, h('span', null, '最近更新'), h('strong', null, new Date(selected.updatedAt).toLocaleString())),
        selected.proposalPending ? h('div', { className: 'tda-info-row' }, h('span', null, '审批状态'), h('strong', null, '等待审批')) : null,
      ),
      h('div', { className: 'tda-detail-section' }, h('h3', null, `依赖关系 · ${predecessors.length + dependents.length + children.length}`),
        predecessors.length ? h('div', { className: 'tda-relation-group' }, h('span', null, '前置任务'), ...predecessors.map(id => {
          const task = taskById.get(id)
          return h('button', { key: id, disabled: !task, className: 'tda-relation', type: 'button', onClick: () => { if (task) { clearFilters(); setSelectedGoal(task.goalId); setSelectedTask(task.id) } } }, task?.subject ?? id)
        })) : null,
        children.length ? h('div', { className: 'tda-relation-group' }, h('span', null, '子任务'), ...children.map(task => h('button', { key: task.id, className: 'tda-relation', type: 'button', onClick: () => { clearFilters(); setSelectedGoal(task.goalId); setSelectedTask(task.id) } }, task.subject ?? task.id))) : null,
        dependents.length ? h('div', { className: 'tda-relation-group' }, h('span', null, '等待本任务'), ...dependents.map(task => h('button', { key: task.id, className: 'tda-relation', type: 'button', onClick: () => { clearFilters(); setSelectedGoal(task.goalId); setSelectedTask(task.id) } }, task.subject ?? task.id))) : null,
        !predecessors.length && !children.length && !dependents.length ? h('span', { className: 'tda-no-relations' }, '暂无任务依赖') : null,
      ),
      h('div', { className: 'tda-detail-section' }, h('h3', null, `证据引用 · ${selected.evidence?.length ?? 0}`),
        ...(selected.evidence?.length ? selected.evidence.map((evidence, index) => h('div', { key: `${index}-${evidence}`, className: 'tda-evidence' }, evidence)) : [h('span', { className: 'tda-no-relations', key: 'none' }, '暂无证据引用')]),
      ),
    )
  }

  const renderDependencies = (): ReactNode => {
    return h('div', { style: { minHeight: '100%', display: 'flex', flexDirection: 'column' } },
      h('div', { className: 'tda-dependency-scope' },
        h('label', null, '依赖图范围', h('select', { value: selectedGoal, 'aria-label': '依赖图目标范围',
          onChange: (e: { target: { value: string } }) => { selectProject(e.target.value) } },
          h('option', { value: '' }, '全部目标'),
          ...goals.map(goal => h('option', { key: goal.goalId, value: goal.goalId }, goal.objective)))),
        h('span', null, dependencyTasks.length + ' 项任务 · ' + (selectedGoal ? '当前目标' : '全部目标'))),
      h('div', { className: 'tda-map-switch', style: { display: 'flex', flexWrap: 'wrap', gap: 6, padding: '12px 14px 0' } },
        ...[true, false].map(full => h('button', {
          key: String(full), type: 'button', 'aria-pressed': showMap === full, onClick: () => setShowMap(full),
          className: 'tda-filter' + (showMap === full ? ' active' : ''),
        }, full ? '全局依赖图' : '单任务追踪')),
        showMap && chain.length > 1 ? h('button', { type: 'button', 'aria-pressed': isolateChain, onClick: () => setLongest(!longest),
          className: 'tda-filter' + (isolateChain ? ' active' : ''), title: '按未完成步骤数量计算' }, '最长待办链 · ' + chain.length) : null),
      !selected ? h('div', { className: 'tda-empty' }, '当前目标没有任务。')
        : showMap ? h(TaskMap, { tasks: dependencyTasks, chain: isolateChain ? chain : undefined, goals: goalById, current: selected, choose: setSelectedTask, status: statusOf }) : renderNeighborhood())
  }

  const renderNeighborhood = (): ReactNode => {
    if (!selected) return null
    const before = selected.blockedBy ?? []
    const after = tasks.filter(task => task.blockedBy?.includes(selected.id)).map(task => task.id)
    const lane = (label: string, ids: readonly string[], direction: 'in' | 'out' | 'focus') =>
      h('section', { className: 'tda-lane ' + direction },
        h('small', null, direction === 'focus' ? label : label + ' · ' + ids.length),
        ids.length === 0 ? h('div', { className: 'tda-placeholder' }, '暂无' + label) : null,
        ...ids.map((id, i) => {
          const task = taskById.get(id)
          const status = task && statusOf(task)
          const y = 50 + ((ids.length - 1) / 2 - i) * 112
          return h('div', { key: id, className: 'tda-node' },
            direction === 'focus' ? null : h('svg', {
              width: 42, height: 100, 'aria-hidden': true, fill: 'none', stroke: '#7095d5', strokeWidth: 1.6,
            }, h('path', { d: direction === 'in'
              ? `M0 50 C22 50 20 ${y} 41 ${y} m-6 -4 l6 4 -6 4`
              : `M0 ${y} C22 ${y} 20 50 41 50 m-6 -4 l6 4 -6 4` })),
            h('button', {
              type: 'button', disabled: !task, title: task?.subject ?? id,
              onClick: () => { clearFilters(); setSelectedGoal(taskById.get(id)?.goalId??''); setSelectedTask(id); if (direction === 'focus') setView('tasks') },
            }, h(Pill, { tone: status?.tone ?? 'gray', children: status?.label ?? '不在快照中' }),
            h('strong', null, task?.subject ?? id),
            h('small', null, task ? task.ownerId ?? '未分配' : '无法查看详情')))
        }))
    return h('div', { className: 'tda-content' },
      h('div', { className: 'tda-graph-tools' }, h('strong', null, '追踪依赖'),
        h('select', { 'aria-label': '定位任务', value: selected.id,
          onChange: (event: { target: { value: string } }) => setSelectedTask(event.target.value) },
        ...dependencyTasks.map(task => h('option', { key: task.id, value: task.id }, task.subject ?? task.id)))),
      h('div', { className: 'tda-canvas' },
        h('div', { className: 'tda-flow' },
          lane('前置任务', before, 'in'), lane('当前任务', [selected.id], 'focus'), lane('后续任务', after, 'out'))),
      h('div', { className: 'tda-section-caption' }, '箭头指向等待方。点击相邻任务继续追踪，点击中心任务返回列表。'))
  }

  const renderWelcome = (): ReactNode => h('section', { className: 'tda-start' },
    h('div', { className: 'tda-start-intro' },
      h('h2', null, '从一件要交付的事开始'),
      h('p', null, '把目标拆成任务，安排先后顺序，最后按标准验收。'),
      h('ol', null, ...['写下交付目标', '明确下一步和前置任务', '记录结果并解锁后续任务'].map((v, i) =>
        h('li', { key: v }, h('span', null, '0' + (i + 1)), v))),
      h('button', { type: 'button', className: 'tda-preview', onClick: switchMode }, '体验多任务示例 →')),
    writable ? editor() : h('div', { className: 'tda-compose' }, h('strong', null, '当前为只读模式'),
      h('p', null, '可在会话中按下方格式发送需求，每行进入收件箱。'),
      h('pre', null, 'TDA 收件箱：\n- 验证安装包\n- 整理发布说明')))
  const editor = () => h(Composer, { scope,key:scope+selectedGoal,
    goals, tasks, initialGoal: goals.find(g => g.goalId === (selectedGoal || selected?.goalId) && g.phase === 'active')?.goalId ?? (selectedGoal ? '' : goals.find(g => g.phase === 'active')?.goalId ?? ''),
    pending, submit,
    cancel: () => { compose(false); report(''); setView('home') },
    complete: (id: string) => { clearFilters(); compose(false); setView('board'); setSelectedTask(id) },
  })

  const openInboxPlan = async (draftId: string) => {
    try {
      const expectedScope = scope
      const result = await submit({ action: 'read-inbox', draftId })
      if (currentScope.current !== expectedScope) return
      if (!result.text || !result.source) throw new Error('未读到需求原文，请刷新重试。')
      if (!result.plan && result.text.length > 2400) throw new Error('需求超过 2400 字，请先在来源会话中拆成较小的需求。')
      setPlanExecution('manual')
      setPlanSource({ ...result.source, text: result.text, plan: result.plan })
      editPlan(true)
      compose(false)
    } catch (error) {
      if (error instanceof Error && error.message) report(error.message)
    }
  }

  const renderInbox = (): ReactNode => {
    const inbox = snapshot?.inbox
    if (inbox === undefined) return h('div', { className: 'tda-empty' }, h('strong', null, '收件箱暂不可用'), h('p', null, 'TDA 正在重试读取数据。'))
    return h('div', { className: 'tda-content' },
      writable && scope ? h(Conversation, { key: scope, submit, pending, open: (src: PlanSource) => {
        if (scope !== currentScope.current) return
        setPlanExecution('manual'); setPlanSource(src); editPlan(true); compose(false)
      } }) : null,
      !inbox.length ? h('p', { className: 'tda-empty' }, '暂无待核对的需求。也可在聊天里发送“TDA 收件箱：”并附上需求，每行一条。') : null,
      ...inbox.map((item, index) => {
        const plan = discussions.find(p => p.id === item.id)
        return h('article', { key: item.id, className: 'tda-inbox-card' },
          h('div', { className: 'tda-inbox-number' }, String(index + 1).padStart(2, '0')),
          h('div', null, h('strong', null, plan ? plan.title : item.id),
            h('span', null, (plan ? plan.count + ' 步 · 第 '+(plan.version??1)+' 版 · '+(plan.questions?plan.questions+' 项待确认 · ':'') : '') + '来源会话 · ' + item.sessionId),
            h('small', null, new Date(item.createdAt).toLocaleString()),
            scope && writable ? h('button', { type: 'button', className: 'tda-action', disabled: pending,
              onClick: () => void openInboxPlan(item.id) }, plan ? '核对对话计划' : '整理成计划') : null))
      }))
  }

  useEffect(()=>{
    if(view==='approvals'&&selectedTask){
      const target=shell.current?.querySelector<HTMLElement>('.tda-current-decision')
      target?.focus({preventScroll:true})
      target?.scrollIntoView({block:'nearest'})
    }
  },[view,selectedGoal,selectedTask])
  const renderApprovals = (): ReactNode => {
    const decisionProps=(goalId:string,taskId:string)=>taskId===selectedTask&&(!selectedGoal||goalId===selectedGoal)
      ?{className:'tda-current-decision',tabIndex:-1,'aria-label':'当前任务的决策',role:'group'}:{}
    const approvals = snapshot?.approvals ?? []
    const rejected = allTasks.filter(t => t.proposalStatus === 'rejected')
    if (!changes.length && (demo || project.healthy) && !approvals.length && !proposals.length && !rejected.length) return h('div', { className: 'tda-empty' }, h('span', { className: 'tda-empty-icon' }, '✓'), h('strong', null, '没有待处理审批'), h('p', null, '需要人工决策的事项会集中显示在这里。'))
    return h('div', { className: 'tda-content' },
      !demo && !project.healthy ? h('p', { role: 'alert' }, '变更记录无法读取，已暂停应用变更。') : null,
      changes.length ? h('h2', null, '对话变更 · ' + changes.length) : null,
      ...changes.map(entry => h('div',{key:entry.id,...decisionProps(entry.goalId,entry.taskId)},h(ChangeReview, { entry, submit, disabled: !writable || pending || !project.healthy,
        inspect: () => { clearFilters(); setSelectedGoal(entry.goalId); setSelectedTask(entry.taskId); setView('dependencies') } }))),
      proposals.length ? h('h2', null, '任务提议 · ' + proposals.length) : null,
      ...proposals.map(t => h('div',{key:t.id,...decisionProps(t.goalId,t.id)},h('article', { className: 'tda-approval-card' },
        h('small', null, goalById.get(t.goalId)?.objective ?? t.goalId), h('h3', null, t.subject ?? t.id),
        h('p', null, t.description), h('button', { className: 'tda-preview', onClick: () => {
          clearFilters(); setSelectedGoal(t.goalId); setSelectedTask(t.id); setView('board')
        } }, '查看任务与依赖'),
        writable && !legacy && goalById.get(t.goalId)?.phase === 'active' ? h(Controls, { task: t, pending, submit, waiting: waiting(t) }) : null))),
      rejected.length ? h('details', null, h('summary', null, '已退回 · ' + rejected.length),
        ...rejected.map(t => h('p', { key: t.id }, (t.subject ?? t.id) + ' · ' + t.proposalReason))) : null,
      approvals.length ? h('p', { className: 'tda-section-caption' }, '以下审批请在对应 DSH 会话中完成') : null, ...approvals.map(approval => h('article', { key: approval.approvalId, className: 'tda-approval-card' }, h('div', { className: 'tda-approval-top' }, h(Pill, { tone: approval.riskLevel === 'high' ? 'red' : 'amber', children: approval.riskLevel }), h('span', null, approval.kind)), h('h3', null, approval.subject), h('p', null, approval.summary), h('small', null, approval.approvalId), ...(approval.riskReasons ?? []).map((reason, index) => h('div', { key: index, className: 'tda-approval-reason' }, reason)))))
  }

  const history=useRef<{scope:string;views:View[];index:number}>({scope:'',views:[],index:-1})
  useEffect(()=>{
    const id=scope+String(!!demo)
    if(history.current.scope!==id)history.current={scope:id,views:[],index:-1}
    const h=history.current
    if(h.views[h.index]===view)return
    h.views=[...h.views.slice(0,h.index+1),view].slice(-30)
    h.index=h.views.length-1
  },[scope,!!demo,view])
  const navigate=(target:View,goal?:string,task?:string)=>{
    if(pending)return
    compose(false);editPlan(false);report('')
    if(goal){clearFilters();setSelectedGoal(goal);setSelectedTask(task??'')}
    else if(target==='dependencies'&&selected)setSelectedTask(selected.id)
    setView(target)
  }
  const canNavigate = !planOpen && !composing && !!tasks.length && !['inbox','approvals','orchestration','artifacts'].includes(view)
  return h('div', { className: 'tda-app', ref: shell, onKeyDown: (event: { key: string;altKey:boolean;ctrlKey:boolean;metaKey:boolean;preventDefault():void; stopPropagation(): void }) => {
    if(event.altKey&&['ArrowLeft','ArrowRight'].includes(event.key)&&!pending&&!finding&&!composing&&!planOpen){
      const h=history.current,index=h.index+(event.key==='ArrowLeft'?-1:1)
      if(h.views[index]){event.preventDefault();event.stopPropagation();h.index=index;navigate(h.views[index]!)}
      return
    }
    if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'&&!pending){event.preventDefault();event.stopPropagation();find(true);return}
    if (expanded && event.key === 'Escape') { event.stopPropagation(); resize() }
  } },
    h('style', null, `
      .tda-app{container-type:inline-size;height:100%;min-height:0;display:flex;flex-direction:column;background:${colors.bg};color:${colors.ink};font:13px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;overflow:hidden}
      .tda-app *{box-sizing:border-box}.tda-header{padding:16px 16px 12px;background:${colors.surface};border-bottom:1px solid ${colors.line}}
      .tda-brand{display:flex;align-items:center;gap:10px}.tda-brand-icon{width:34px;height:34px;border-radius:11px;background:#eaf1ff;color:${colors.accent};display:grid;place-items:center;font-size:17px}
      .tda-brand-copy{min-width:0;flex:1}.tda-brand-copy strong{display:block;font-size:15px;letter-spacing:.1px}.tda-brand-copy span{font-size:12px;color:${colors.muted}}
      .tda-icon-button{border:0;background:transparent;color:${colors.muted};width:30px;height:30px;border-radius:8px;display:grid;place-items:center;cursor:pointer}.tda-icon-button:hover{background:${colors.bg};color:${colors.accent}}
      .tda-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:7px;margin-top:14px}.tda-kpi{border:1px solid ${colors.line};border-radius:10px;background:${colors.surface};padding:8px 9px;min-width:0}.tda-kpi span{display:block;color:${colors.muted};font-size:12px;white-space:nowrap}.tda-kpi strong{display:block;font-size:18px;line-height:1.3;margin-top:2px;font-variant-numeric:tabular-nums}
      .tda-tabs{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));background:${colors.surface};border-bottom:1px solid ${colors.line};padding:0 8px}.tda-tab{position:relative;border:0;background:transparent;color:${colors.muted};height:42px;display:flex;align-items:center;justify-content:center;gap:5px;font-size:12px;cursor:pointer;padding:0 3px}.tda-tab.active{color:${colors.accent};font-weight:600}.tda-tab.active:after{content:"";height:2px;border-radius:2px;background:${colors.accent};position:absolute;left:12px;right:12px;bottom:0}.tda-tab-count{font-size:12px;min-width:16px;height:16px;border-radius:8px;background:${colors.bg};display:grid;place-items:center;padding:0 4px}.tda-tab.active .tda-tab-count{background:#eaf1ff;color:${colors.accent}}
      .tda-summary{padding:8px 14px;background:${colors.surface};border-bottom:1px solid ${colors.line};display:flex;gap:6px;align-items:center;overflow:auto;scrollbar-width:none}.tda-summary::-webkit-scrollbar{display:none}.tda-summary-item{white-space:nowrap;font-size:12px;color:${colors.muted};border:1px solid ${colors.line};border-radius:20px;padding:4px 8px}.tda-summary-item b{color:${colors.ink};font-weight:650}
      .tda-body{min-height:0;flex:1;overflow:auto}.tda-content{padding:12px;display:flex;flex-direction:column;gap:10px}.tda-toolbar{display:grid;grid-template-columns:minmax(0,1fr) 140px;gap:7px}.tda-search{height:34px;border:1px solid ${colors.line};border-radius:8px;background:${colors.surface};display:flex;align-items:center;gap:7px;padding:0 9px;color:${colors.muted}}.tda-search input{border:0;outline:0;min-width:0;width:100%;font:inherit;background:transparent;color:${colors.ink};font-size:12px}.tda-toolbar select{height:34px;min-width:0;border:1px solid ${colors.line};border-radius:8px;background:${colors.surface};padding:0 7px;color:${colors.ink};font-size:12px}
      .tda-current-decision{outline:2px solid #269487;outline-offset:2px;border-radius:12px;scroll-margin:12px}
      .tda-current-decision::before{content:'当前任务';display:block;font-size:12px;font-weight:600;color:inherit;padding:6px 12px}
      .tda-filter-row{display:flex;gap:5px;overflow:auto;scrollbar-width:none}.tda-filter{flex:none;border:1px solid ${colors.line};border-radius:18px;background:${colors.surface};color:${colors.muted};font-size:12px;padding:5px 8px;cursor:pointer}.tda-filter.active{border-color:#c4d8ff;background:#eaf1ff;color:${colors.accent};font-weight:600}
      .tda-goal-group{background:${colors.surface};border:1px solid ${colors.line};border-radius:12px;overflow:hidden}.tda-goal-head{padding:10px 11px 7px;display:flex;gap:8px;align-items:center}.tda-goal-mark{width:27px;height:27px;flex:none;background:#f1f4fa;border-radius:8px;color:${colors.accent};display:grid;place-items:center}.tda-goal-copy{min-width:0;flex:1}.tda-goal-copy strong{display:block;font-size:12px;line-height:1.3}.tda-goal-copy span{display:block;color:${colors.muted};font-size:12px;margin-top:2px}.tda-progress{color:${colors.muted};font-size:12px}.tda-progress-track{height:3px;background:${colors.bg};margin:0 11px 6px;border-radius:4px;overflow:hidden}.tda-progress-track span{height:100%;display:block;background:${colors.accent};border-radius:4px}
      .tda-task-list{display:flex;flex-direction:column}.tda-task-card{width:100%;display:flex;align-items:center;gap:6px;text-align:left;padding:9px 10px 9px 12px;border:0;border-top:1px solid ${colors.line};background:transparent;color:${colors.ink};cursor:pointer}.tda-task-card:hover{background:#f8faff}.tda-task-card.is-selected{background:#f0f5ff;box-shadow:inset 2px 0 ${colors.accent}}.tda-task-main{flex:1;min-width:0}.tda-task-title{display:block;font-size:14px;line-height:1.35;font-weight:580;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.tda-task-subtitle{display:block;font-size:12px;color:${colors.muted};overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-top:2px}.tda-task-meta{display:flex;align-items:center;gap:5px;margin-top:5px;min-width:0}.tda-owner{font-size:12px;color:${colors.muted};overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.tda-task-card>svg{color:#a4adba;flex:none}
      .tda-pill{display:inline-flex;align-items:center;white-space:nowrap;border-radius:12px;padding:2px 7px;font-size:12px;line-height:1.5;font-weight:600}.tda-gray{background:#f0f2f5;color:#626d7a}.tda-blue{background:#eaf1ff;color:#2865c7}.tda-green{background:#e8f7ef;color:#16804a}.tda-amber{background:#fff5dd;color:#9b6800}.tda-red{background:#fff0ef;color:#bd4238}.tda-violet{background:#f1edff;color:#684bbb}
      .tda-empty{min-height:180px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;color:${colors.muted};padding:26px 20px}.tda-empty strong{color:${colors.ink};font-size:12px;margin-top:10px}.tda-empty p{font-size:12px;margin:5px 0 0;max-width:230px}.tda-empty-icon{width:36px;height:36px;border-radius:12px;background:#edf1f7;color:#6782ad;display:grid;place-items:center;font-size:18px}
      .tda-inspector{border-top:1px solid ${colors.line};background:${colors.surface};max-height:48%;overflow:auto}.tda-inspector-head{position:sticky;top:0;background:${colors.surface};height:34px;padding:0 12px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid ${colors.line};font-size:12px;color:${colors.muted};z-index:1}.tda-detail-empty{height:90px;display:flex;align-items:center;gap:9px;padding:12px;color:${colors.muted};font-size:12px}.tda-detail-symbol{width:28px;height:28px;border-radius:9px;background:#f0f4fa;color:${colors.accent};display:grid;place-items:center;font-size:17px}.tda-detail-empty strong{color:${colors.ink};display:block;font-size:12px}.tda-detail-empty span{display:block}.tda-detail{padding:11px 13px 14px}.tda-detail-kicker{display:flex;align-items:center;gap:8px;color:${colors.muted};font-size:12px}.tda-detail h2{font-size:14px;line-height:1.35;margin:8px 0 3px}.tda-detail-goal{color:${colors.muted};font-size:12px;margin:0}.tda-detail-section{padding-top:11px;margin-top:11px;border-top:1px solid ${colors.line}}.tda-detail-section h3{font-size:12px;margin:0 0 7px}.tda-info-row{display:flex;justify-content:space-between;gap:10px;padding:5px 0;font-size:12px}.tda-info-row span{color:${colors.muted}}.tda-info-row strong{text-align:right;font-weight:550;overflow-wrap:anywhere}.tda-alert{margin-top:10px;border:1px solid #ffdfd5;background:#fff7f3;border-radius:8px;padding:8px;font-size:12px;color:#a74730}.tda-alert p{margin:4px 0 0;color:#73554b}.tda-relation-group{display:flex;flex-direction:column;gap:4px;margin-top:7px}.tda-relation-group>span{font-size:12px;color:${colors.muted}}.tda-relation{border:1px solid ${colors.line};border-radius:7px;background:${colors.surface};text-align:left;padding:6px 8px;font-size:12px;cursor:pointer;color:${colors.ink}}.tda-no-relations{color:${colors.muted};font-size:12px}.tda-evidence{padding:6px 8px;border-radius:7px;background:${colors.bg};font-size:12px;margin-top:5px;overflow-wrap:anywhere}
      .tda-section-caption{color:${colors.muted};font-size:12px;margin:0 0 2px}.tda-inbox-card,.tda-approval-card{background:${colors.surface};border:1px solid ${colors.line};border-radius:10px;padding:10px;display:flex;gap:9px}.tda-inbox-number{width:25px;height:25px;flex:none;border-radius:8px;background:#eff4fc;color:${colors.accent};display:grid;place-items:center;font-size:12px;font-weight:650}.tda-inbox-card>div:last-child{min-width:0}.tda-inbox-card strong,.tda-inbox-card span,.tda-inbox-card small{display:block;overflow-wrap:anywhere}.tda-inbox-card strong{font-size:12px}.tda-inbox-card span,.tda-inbox-card small{font-size:12px;color:${colors.muted};margin-top:3px}.tda-approval-card{display:block}.tda-approval-top{display:flex;gap:7px;align-items:center;color:${colors.muted};font-size:12px}.tda-approval-card h3{font-size:12px;margin:8px 0 3px}.tda-approval-card p{font-size:12px;color:${colors.muted};margin:0}.tda-approval-card>small{display:block;color:${colors.muted};font-size:12px;margin-top:8px}.tda-approval-reason{font-size:12px;color:#945f12;background:#fff8e8;margin-top:5px;padding:5px 7px;border-radius:6px}

      .tda-footer{padding:7px 11px;border-top:1px solid ${colors.line};background:${colors.surface};display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;color:${colors.muted}}.tda-footer-status{display:flex;align-items:center;gap:5px;min-width:0}.tda-dot{width:6px;height:6px;flex:none;border-radius:50%;background:#28a56d}.tda-dot.error{background:#d05a50}.tda-footer span:last-child{white-space:nowrap}.tda-warning{padding:6px 12px;background:#fff6df;color:#8d6410;font-size:12px;border-bottom:1px solid #f3e2b7}.tda-dependency-view{gap:12px}
      .tda-work{min-height:0;flex:1;display:flex;flex-direction:column}
      .tda-welcome{margin:clamp(12px,6cqw,70px) auto;padding:20px;width:min(94%,440px);text-align:center}
      .tda-welcome svg{max-width:320px}.tda-welcome h2{font-size:20px;margin:18px 0 8px}
      .tda-welcome p,.tda-welcome small{display:block;color:${colors.muted};line-height:1.8;margin:8px 0}
      .tda-welcome pre{padding:14px 18px;margin:18px 0;border:1px solid ${colors.line};border-radius:12px;background:${colors.surface};text-align:left;font:inherit;line-height:1.8;white-space:pre-wrap}
      .tda-action{border:0;border-radius:9px;padding:10px 20px;background:${colors.accent};color:white;cursor:pointer;margin:6px 0}
      .tda-action:hover{filter:brightness(.93)}.tda-app button:focus-visible,.tda-search:focus-within{outline:2px solid ${colors.accent};outline-offset:-2px}
      .tda-groups{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(285px,100%),1fr));align-items:start;gap:12px}
      .tda-graph-tools{display:flex;align-items:center;justify-content:space-between;gap:8px}
      .tda-graph-tools select{min-width:0;max-width:65%;background:${colors.surface};color:inherit;border:1px solid ${colors.line};border-radius:8px;padding:7px}
      .tda-canvas{overflow:auto;border:1px solid ${colors.line};border-radius:14px;background:radial-gradient(#91aacf44 1px,transparent 1px) 0 0/16px 16px}
      .tda-flow{min-width:452px;max-width:920px;margin:auto;padding:32px 12px;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));align-items:center;gap:42px;min-height:320px}
      .tda-lane{display:grid;gap:12px;min-width:0}
      .tda-lane>small{font-size:12px;color:${colors.muted};text-align:center}
      .tda-node{position:relative;height:100px;min-width:0}
      .tda-node svg{position:absolute;overflow:visible;pointer-events:none;top:0;right:-42px}
      .tda-lane.out svg{left:-42px}
      .tda-node button,.tda-placeholder{display:flex;flex-direction:column;align-items:flex-start;justify-content:center;width:100%;height:100px;gap:6px;border:1px solid ${colors.line};border-radius:12px;background:${colors.surface};color:inherit;text-align:left;padding:10px;box-shadow:0 3px 8px #1a365408;cursor:pointer}
      .tda-node strong,.tda-node small{max-width:100%;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
      .tda-node small{color:${colors.muted};font-size:12px}
      .tda-node button:hover,.tda-lane.focus button{border-color:${colors.accent};box-shadow:0 0 0 3px #377eeb18}
      .tda-placeholder{border-style:dashed;align-items:center;color:${colors.muted};cursor:default}
      .tda-relation:hover{border-color:${colors.accent}}.tda-app button:disabled{opacity:.65;cursor:default}
      .tda-detail,.tda-goal-copy,.tda-approval-card{overflow-wrap:anywhere}
      .tda-kpi strong.tda-kpi-blue{color:#316ac7}.tda-kpi strong.tda-kpi-green{color:#178253}.tda-kpi strong.tda-kpi-amber{color:#af7007}.tda-kpi strong.tda-kpi-red{color:#c85244}
      @container (min-width:800px){
        .tda-work{flex-direction:row}.tda-inspector{width:clamp(264px,30cqw,360px);max-height:none;border-top:none;border-left:1px solid ${colors.line}}
        .tda-content,.tda-detail{padding:20px}.tda-goal-copy strong,.tda-tab{font-size:14px}
        .tda-kpi{display:flex;justify-content:space-between;align-items:center;padding:10px 15px}.tda-kpi strong{font-size:21px}
        .tda-flow{min-height:400px}
      }
      @container (max-width:480px){
        .tda-tab svg,.tda-tab-count{display:none}.tda-toolbar{grid-template-columns:minmax(0,1fr) 34%}
        .tda-kpi{padding:6px}.tda-kpi span{font-size:11px}.tda-inspector{max-height:40%}
        .tda-flow{min-width:0;display:flex;flex-direction:column;gap:24px;padding:20px 12px}
        .tda-lane{width:100%;grid-template-columns:repeat(auto-fit,minmax(min(125px,100%),1fr));position:relative;gap:6px}
        .tda-lane>small{grid-column:1/-1}.tda-node svg{display:none}
        .tda-lane:not(.out):after{content:"↓";position:absolute;top:100%;left:50%;color:${colors.accent};font-size:16px}
        .tda-placeholder{height:38px}
      }
    `),
    h('style', null, workspaceStyle + sourceStyle + noticesStyle + briefStyle + changeStyle + conversationStyle + homeStyle + orchestrationStyle + expandedStyle + artifactStyle + healthStyle),
    h('header', { className: 'tda-header' },
      h('div', { className: 'tda-brand' },
        h('div', { className: 'tda-brand-icon' }, h(Glyph, { name: 'grid', size: 21 })),
        h('div', { className: 'tda-brand-copy' }, h('strong', null, '任务全景'),
          h('span', null, demo ? '示例预览 · 不写入工作区' : tasks.length ? goals.length + ' 个目标 · ' + tasks.length + ' 项任务' : '个人工作台')),
        expanded && canNavigate ? h('button', { className: 'tda-expand', 'aria-pressed': log, onClick: () => toggleLog(!log) }, '时间线') : null,
        h('button', { type: 'button', className: 'tda-expand', onClick: resize,
          'aria-label': expanded ? '返回侧栏' : '展开工作区', title: expanded ? '返回侧栏 · Esc' : '展开工作区' }, expanded ? '↙ 收起' : '↗ 展开'),
        demo ? h('button', { type: 'button', className: 'tda-action', onClick: switchMode }, '退出示例') :
          h('button', { className: 'tda-icon-button', type: 'button', title: '刷新数据', disabled: busy || pending, onClick: () => { setBusy(true); reload(n => n + 1) } }, h(Glyph, { name: 'refresh' })),
        writable && !planOpen && !composing ? h('button', { className: 'tda-action', type: 'button', onClick: () => { compose(true); report('') } }, '＋ 新建任务') : null)),
    h('style',null,navStyle+scheduleStyle),
    h(Navigation,{tabs,view,pending,navigate,find:()=>find(true)}),
    finding?h(Finder,{view,tabs,goals,tasks,pending,navigate,close:()=>find(false)}):null,
    !demo && !error && !legacy && !planOpen && !composing && project.healthy ? h(Notices,{
      items:project.notices??[],submit,disabled:pending||!writable,open:n=>{
        const task=tasks.find(t=>t.id===n.taskId && t.goalId===n.goalId)
        if(task && n.runId) return openRun(task,n.runId)
        clearFilters();setSelectedGoal(n.goalId);setSelectedTask(task?.id??'')
        setView(n.kind.endsWith('待决策')?'approvals':'board')
      }
    }):null,
    !demo && legacy && !error ? h('div', { className: 'tda-warning' }, '界面和服务版本未匹配，请通过底部「连接诊断」检查。') : null,
    !demo && live && !key && !error ? h('div', { className: 'tda-warning' }, '当前仅支持查看。TDA 写入通道不可用，请检查插件连接与防重复记录状态。') : null,
    message && !demo ? h('div', { className: 'tda-warning', role: 'alert' }, message) : null,
    !demo && error ? h('div', { className: 'tda-warning' }, snapshot ? `刷新遇到问题，正在显示上次数据 · ${error}` : `无法连接 TDA · ${error}`) : null,
    snapshot?.degraded.length ? h('div', { className: 'tda-warning' }, `部分数据源暂不可用 · ${snapshot.degraded.join('、')}`) : null,
    h('div', { className: 'tda-work' },
      expanded && canNavigate ? h(GoalRail, { goals, tasks, goal: selectedGoal, choose: id => {
        selectProject(id); if (view === 'home') setView('dependencies')
      } }) : null,
      h('main', { key: view, className: 'tda-body' },
        !snapshot ? h('div', { className: 'tda-empty' }, error ? '正在重试连接…' : '正在同步任务…')
          : planOpen && scope && !demo ? h(PlanEditor, { key: scope + (planSource?.id ?? ''), scope, writable, submit, previewKey: error ? '' : previewKey, source: planSource, initialExecution: planExecution,
            close: () => { editPlan(false); report('') },
            done: (goalId: string, first: string, agents: boolean) => {
              if (currentScope.current !== scope) return
              clearFilters(); editPlan(false); setSelectedGoal(goalId); setSelectedTask(first); setView(agents ? 'orchestration' : 'board')
            } })
          : composing && writable ? h('div', { className: 'tda-compose-wrap' }, editor())
          : view === 'home' ? h('div',{style:{minWidth:0}},
            h('style',null,recentStyle),
            ...(!demo?orchestration?.plans??[]:[]).flatMap(p=>{
              const a=p.delegation
              if(!a||a.state==='stopped')return []
              return [h('button',{key:p.id,type:'button',className:'tda-preview',style:{display:'block',width:'100%',textAlign:'left',padding:12,whiteSpace:'normal',overflowWrap:'anywhere'},
                onClick:()=>{clearFilters();setSelectedGoal(p.goalId);setSelectedTask('');setView('orchestration')}},
                h('strong',null,({active:'自主执行',paused:'已暂停',blocked:'需要处理',done:'已自动交付'})[a.state]+' · '+p.objective+' · '+a.approved.length+'/'+p.steps.length),
                h('div',null,a.message+' →'))]
            }),
            h(Overview, { key: scope + String(!!demo), tasks, goals, scope, collaboration, memory:deskMemory,
            recent:h(RecentWork,{recent,tasks,goals,label:t=>statusOf(t).label,open:t=>{
              if(collaboration(t.id))return openRun(t)
              clearFilters();setSelectedGoal(t.goalId);setSelectedTask(t.id)
              if(t.proposalPending||changes.some(c=>c.taskId===t.id&&c.goalId===t.goalId))setView('approvals')
              else if(waiting(t)){setShowMap(true);setView('dependencies')}
              else setView('board')
            }}),
            decisions: changes.map(r=>r.taskId),
            locate: (task,kind) => { clearFilters(); setSelectedGoal(task.goalId); setSelectedTask(task.id); setShowMap(true); setView(kind === '受阻' ? 'dependencies' : 'approvals') }, demo: !!demo, sample: switchMode, drafts: discussions.length, discussion: () => setView('inbox'),
            plan: () => { setPlanExecution('manual'); setPlanSource(undefined); editPlan(true) },
            inspect: (task: Task) => { if (collaboration(task.id)) return openRun(task); clearFilters(); setSelectedGoal(task.goalId); setSelectedTask(task.id); setView('board') },
            open: (id: string) => { clearFilters(); setSelectedGoal(id); setSelectedTask(''); setView('board') } }))
          : view === 'orchestration' ? h(Orchestration, { key: JSON.stringify([scope,!!demo,selectedGoal]), changeGoal:selectProject, data: demo ? null : orchestration,
            goals, tasks, submit, writable, pending, demo: !!demo, initialGoal: selectedGoal,
            locate:openRun,
            verify:(task:Task)=>{clearFilters();setSelectedGoal(task.goalId);setSelectedTask(task.id);setView('board')},
            runFocus, focus: orchestration?.plans.find(p => p.runs?.some(r => r.id === runFocus))?.id ?? working.get(selectedTask) ?? awaiting.get(selectedTask) ?? orchestration?.plans.slice().reverse().find(p=>p.inputs?.some(i=>i.taskId===selectedTask))?.id ?? '',
            open: (goalId: string) => { clearFilters(); setSelectedGoal(goalId); setSelectedTask(''); setView('board') },
            newPlan: () => { setPlanExecution('agents'); setPlanSource(undefined); editPlan(true) } })
          : view === 'artifacts' ? h(Artifacts, { key: JSON.stringify([scope,!!demo,selectedGoal]), changeGoal:selectProject, scope, access: writable ? key : '', submit, pending, writable, tasks, goals, data: demo ? null : orchestration, initial: selectedGoal,
            open: (task, run) => { if (run) return openRun(task, run); clearFilters(); setSelectedGoal(task.goalId); setSelectedTask(task.id); setView('board') } })
          : view === 'inbox' ? renderInbox() : view === 'approvals' ? renderApprovals()
          : !tasks.length ? renderWelcome() : view === 'dependencies' ? renderDependencies() : renderTasks()),
      !planOpen && view !== 'home' && !composing && detailVisible && selected && view !== 'inbox' && view !== 'approvals' && view !== 'artifacts' && view !== 'orchestration' ? h('section', { key: selected.id, className: 'tda-inspector' },
        h('div', { className: 'tda-inspector-head' }, h('span', null, '任务详情'), view !== 'dependencies' ? h('button', { type: 'button', className: 'tda-icon-button', 'aria-label': '关闭详情', onClick: () => setSelectedTask('') }, '×') : null,
          h('button', { type: 'button', className: 'tda-icon-button', style: { width: 'auto', color: colors.accent },
            onClick: () => { setQuery(''); setStatusFilter('all'); setSelectedTask(selected.id); setView(view === 'dependencies' ? 'tasks' : 'dependencies') } },
          view === 'dependencies' ? '返回任务列表' : '查看依赖图')),
        renderDetail()) : null),
    expanded && log && canNavigate ? h(RunLog, { tasks: dependencyTasks, data: demo ? null : orchestration, selected: selected?.id ?? '',
      choose: task => { setQuery(''); setStatusFilter('all'); setLongest(false); setSelectedTask(task.id); if (view === 'home') setView('tasks') } }) : null,
    health && !demo ? h(Connection, { scope, host: hostBuild, writable, error, data: orchestration, recovery, refresh: () => reload(n => n + 1) }) : null,
    h('footer', { className: 'tda-footer' },
      h('div', { className: 'tda-footer-status' },
        h('i', { className: 'tda-dot' + (error && !demo ? ' error' : ''), style: demo ? { background: '#d5902a' } : undefined }),
        demo ? '本地示例 · 不写入工作区' : error ? '正在重连' : live ? (writable ? '已同步 · TDA 共享任务库' : '已同步 · 只读') : '连接中…'),
      !demo ? h('button', { type: 'button', className: 'tda-check-connection', 'aria-expanded': health, onClick: () => inspectHost(!health) }, '连接诊断') : null,
      h('span', null, demo ? '示例模式' : live ? new Date(live.at).toLocaleTimeString() : '—')),
  )
}

/** DSH client services required by the right-sidebar registration. */
export const inject = ['slots', 'sidebarRightTabs']

/** Register the native TDA task panorama in the DSH right sidebar. */
export function apply(ctx: Context): void {
  const disposeTab = ctx.sidebarRightTabs.register({
    id: TAB_ID,
    kind: TAB_ID,
    priority: 'extension',
    title: () => 'TDA 任务全景',
    guide: [{ id: TAB_ID, order: 40, title: () => '任务全景', description: () => '跨任务、收件箱、依赖和审批的原生 TDA 工作台', icon: ({ size = 16 }: { size?: number }) => h('span', { style: { fontSize: size } }, '◈') }],
  })
  const disposeSeat = ctx.slots.inject('sidebar.right.pane.tab', () =>
    ctx.slots.register({ name: 'sidebar.right.pane.tab', key: TAB_ID }, PanoramaPanel),
  )
  const stopNotices=monitorNotices()
  ctx.effect(() => () => { stopNotices(); disposeSeat(); disposeTab() }, 'tda panorama: native client panel')
}

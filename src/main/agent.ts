/**
 * 课讯哨兵 · 一句话指挥（模型驱动的 Agent 流程，v1.3.0）
 *
 * 和传统「一次调用出结果」的 AI 功能不同，这里由模型自己决定：
 *   先查什么 → 看到结果后再做什么 → 什么时候停下来问人 → 什么时候收尾。
 *
 * 设计上的三条硬约束（对应《数智编程技术基础及应用》的权限与安全要求）：
 *   1. 工具白名单：模型只能调用 TOOL_DEFS 里列出的 8 个本机工具，没有文件/网络/命令执行能力。
 *   2. 读写分离：只读工具（查任务/统计/冲突/时间换算）自动执行；写工具（新建/改截止/完成/删除）
 *      一律暂停，把改动做成「确认卡」等用户点确认后才真正写库；用户拒绝就绝不写。
 *   3. 有界循环：最多 MAX_ROUNDS 轮模型调用；单次模型请求 90 秒超时；待确认超过 15 分钟自动失效。
 *
 * 时间换算仍然交给本地确定性代码 parseDue（模型只传中文时间短语），复用 timeparse.ts 的解析能力。
 */
import { randomUUID } from 'node:crypto'
import { store, TaskRow } from './db'
import { getApiKey, readSettings } from './settings'
import { authState } from './auth'
import { parseDue, fmt } from './timeparse'

export const AGENT_PROMPT_VERSION = 'cs-agent-v1.0'

const MAX_ROUNDS = 8
const MODEL_TIMEOUT_MS = 120000
const PENDING_TTL_MS = 15 * 60 * 1000
const HISTORY_KEEP_MS = 30 * 60 * 1000

const WD = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

// ---------------------------------------------------------------------------
// 对外类型（与 renderer/src/types.ts 中的 Agent* 保持一致）
// ---------------------------------------------------------------------------

export interface AgentStep {
  id: string
  tool: string
  title: string
  argsText: string
  result: string
  status: 'ok' | 'error' | 'pending' | 'denied'
  read: boolean
  at: number
}

export interface AgentPendingAction {
  id: string
  tool: string
  title: string
  summary: string
  changes: { label: string; before: string; after: string }[]
  note?: string
  danger?: boolean
}

export interface AgentRunResult {
  id: string
  status: 'running' | 'awaiting_confirm' | 'done' | 'error' | 'cancelled'
  input: string
  model: string
  provider: string
  latencyMs: number
  steps: AgentStep[]
  pending?: AgentPendingAction
  answer?: string
  error?: string
  runId?: string
  writes: number
}

// ---------------------------------------------------------------------------
// 工具定义（OpenAI function calling 格式；所有工具都只读/写本地 sql.js 数据库）
// ---------------------------------------------------------------------------

const TOOL_DEFS: any[] = [
  {
    type: 'function',
    function: {
      name: 'list_tasks',
      description:
        '查询本机任务列表（只读）。可按状态、课程、标题关键词、截止时间范围筛选，按截止时间升序返回。需要任务 id、核对任务是否存在、找最近截止的任务时调用。',
      parameters: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['open', 'done', 'all'], description: 'open=只看未完成（默认）；done=只看已完成；all=全部' },
          course: { type: 'string', description: '按课程名筛选，包含匹配，可不填' },
          keyword: { type: 'string', description: '按任务标题关键词筛选，包含匹配，可不填' },
          within_hours: { type: 'number', description: '只看已逾期或将在未来 N 小时内截止的未完成任务；不填表示不限时间' },
          limit: { type: 'number', description: '最多返回几条，默认 12，最大 30' }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'week_stats',
      description:
        '查看本周任务统计（只读）：今天截止、48 小时内截止、已逾期、本周完成、本周新增、待办总数、时间冲突组数，以及最近要交的、已经逾期的几项任务。',
      parameters: { type: 'object', properties: {} }
    }
  },
  {
    type: 'function',
    function: {
      name: 'find_conflicts',
      description: '检查未完成任务里的时间冲突（只读）：两个任务截止时间相隔不到 2 小时就算冲突，返回冲突对和相隔分钟数。',
      parameters: { type: 'object', properties: {} }
    }
  },
  {
    type: 'function',
    function: {
      name: 'parse_time',
      description: '用本机规则把中文时间短语换算成具体时间（只读）。例如「明天 12 点」「本周五 23:59」「12月25日」「下周三下午 3:00」。',
      parameters: {
        type: 'object',
        properties: { phrase: { type: 'string', description: '要换算的中文时间短语' } },
        required: ['phrase']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'create_task',
      description: '新建一个任务（写操作，会先弹确认卡，用户点确认后才真正写入本机任务表）。',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: '任务名，动词开头，例如「提交读书报告」' },
          course: { type: 'string', description: '课程名，用户没提就不填' },
          due_text: { type: 'string', description: '截止时间的中文短语，例如「明天 20:00」「本周五 23:59」「12月25日 23:59」；用户没提截止时间就不填' },
          location: { type: 'string', description: '地点或提交平台，可不填' },
          kind: { type: 'string', enum: ['作业', '考试', '实验', '活动', '其他'], description: '任务类型，默认「作业」' },
          effort_min: { type: 'number', description: '预计要花多少分钟，10-480，可不填' },
          next_action: { type: 'string', description: '现在马上能做的第一步，一句话，可不填' }
        },
        required: ['title']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'update_task_due',
      description: '修改一个未完成任务的截止时间（写操作，会先弹确认卡，用户点确认后才写入）。task_id 必须来自 list_tasks 的真实 id，不能编造。',
      parameters: {
        type: 'object',
        properties: {
          task_id: { type: 'string', description: '要改的任务 id，必须来自 list_tasks 的返回' },
          due_text: { type: 'string', description: '新的截止时间短语，例如「明天 12:00」「12月23日 23:59」' },
          reason: { type: 'string', description: '一句话修改原因，可不填' }
        },
        required: ['task_id', 'due_text']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'complete_task',
      description: '把一个任务标记为已完成（写操作，会先弹确认卡，用户点确认后才写入）。',
      parameters: {
        type: 'object',
        properties: { task_id: { type: 'string', description: '要完成的任务 id，必须来自 list_tasks 的返回' } },
        required: ['task_id']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'delete_task',
      description: '删除一个任务（危险写操作，会先弹一张醒目的确认卡；除非用户明确要求删除，否则不要调用）。',
      parameters: {
        type: 'object',
        properties: {
          task_id: { type: 'string', description: '要删除的任务 id，必须来自 list_tasks 的返回' },
          reason: { type: 'string', description: '删除原因，可不填' }
        },
        required: ['task_id']
      }
    }
  }
]

const WRITE_TOOLS = new Set(['create_task', 'update_task_due', 'complete_task', 'delete_task'])

const TOOL_META: Record<string, { title: string; read: boolean; danger?: boolean }> = {
  list_tasks: { title: '查询任务', read: true },
  week_stats: { title: '查看本周统计', read: true },
  find_conflicts: { title: '检查时间冲突', read: true },
  parse_time: { title: '解析时间短语', read: true },
  create_task: { title: '新建任务', read: false },
  update_task_due: { title: '调整截止时间', read: false },
  complete_task: { title: '标记完成', read: false },
  delete_task: { title: '删除任务', read: false, danger: true }
}

// ---------------------------------------------------------------------------
// 格式化小工具
// ---------------------------------------------------------------------------

function uid(): string {
  return randomUUID()
}

function truncate(text: string, n: number): string {
  const s = String(text || '')
  return s.length > n ? `${s.slice(0, n)}…` : s
}

/** 2026-12-22T12:00 → 12月22日 周二 12:00（跨年才带年份） */
function fmtHuman(iso: string | null | undefined): string {
  if (!iso) return '未设置'
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/)
  if (!m) return String(iso)
  const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])
  const now = new Date()
  const md = d.getFullYear() === now.getFullYear() ? `${+m[2]}月${+m[3]}日` : `${+m[1]}年${+m[2]}月${+m[3]}日`
  return `${md} ${WD[d.getDay()]} ${m[4]}:${m[5]}`
}

function nowLine(d: Date): string {
  const [date, time] = fmt(d).split('T')
  return `${date} ${WD[d.getDay()]} ${time}`
}

function compactTask(t: TaskRow): any {
  return {
    id: t.id,
    title: t.title,
    course: t.course || '',
    due: t.due_at || '',
    due_text: t.due_text || '',
    status: t.status === 'done' ? 'done' : 'open',
    location: t.location || '',
    conflict: t.conflict_label || '',
    effort_min: t.ai_effort_min || 0,
    next_action: t.ai_next_action || ''
  }
}

function compactRef(t: TaskRow | undefined): any {
  if (!t) return { id: '', title: '（已不存在）', course: '', due: '' }
  return { id: t.id, title: t.title, course: t.course || '', due: t.due_at || '' }
}

// ---------------------------------------------------------------------------
// 只读工具
// ---------------------------------------------------------------------------

interface ReadResult {
  data: any
  summary: string
  argsText?: string
}

function execListTasks(args: any): ReadResult {
  const { tasks } = store.listTasks()
  let list = tasks
  const status = args.status === 'done' || args.status === 'all' ? args.status : 'open'
  if (status === 'open') list = list.filter((t) => t.status !== 'done')
  else if (status === 'done') list = list.filter((t) => t.status === 'done')
  if (args.course) list = list.filter((t) => (t.course || '').includes(String(args.course).trim()))
  if (args.keyword) {
    const kw = String(args.keyword).trim().toLowerCase()
    list = list.filter((t) => (t.title || '').toLowerCase().includes(kw))
  }
  const hours = Number(args.within_hours)
  if (Number.isFinite(hours) && hours > 0) {
    const horizon = Date.now() + Math.min(hours, 720) * 3600 * 1000
    list = list.filter((t) => t.status !== 'done' && !!t.due_at && new Date(t.due_at).getTime() <= horizon)
  }
  const limit = Math.max(1, Math.min(30, Math.round(Number(args.limit) || 12)))
  const total = list.length
  const slice = list.slice(0, limit)
  const parts: string[] = []
  parts.push(status === 'done' ? '已完成' : status === 'all' ? '全部' : '未完成')
  if (args.course) parts.push(`课程「${String(args.course).trim()}」`)
  if (args.keyword) parts.push(`关键词「${String(args.keyword).trim()}」`)
  if (Number.isFinite(hours) && hours > 0) parts.push(`${Math.round(hours)} 小时内截止或已逾期`)
  if (args.limit) parts.push(`最多 ${limit} 条`)
  return {
    data: { total, returned: slice.length, tasks: slice.map(compactTask) },
    summary: total === 0 ? '没有符合条件的任务' : `找到 ${total} 条任务${total > slice.length ? `（返回前 ${slice.length} 条）` : ''}`,
    argsText: parts.join(' · ')
  }
}

function execWeekStats(): ReadResult {
  const s = store.weekStats()
  const { tasks, conflicts } = store.listTasks()
  const nowStr = fmt(new Date())
  const open = tasks.filter((t) => t.status !== 'done')
  const upcoming = open.filter((t) => t.due_at && t.due_at >= nowStr).slice(0, 5).map(compactTask)
  const overdueList = open.filter((t) => t.due_at && t.due_at < nowStr).slice(0, 5).map(compactTask)
  return {
    data: {
      today_due: s.today,
      within_48h: s.soon,
      overdue: s.overdue,
      done_this_week: s.doneThisWeek,
      created_this_week: s.createdThisWeek,
      open: s.open,
      total: s.total,
      conflict_pairs: conflicts.length,
      upcoming,
      overdue_list: overdueList,
      note: 'today_due 是今天截止的未完成任务（含今天早些时候已过期）；within_48h 是现在起 48 小时内截止的未完成任务'
    },
    summary: `今天截止 ${s.today} · 48 小时内 ${s.soon} · 逾期 ${s.overdue} · 本周完成 ${s.doneThisWeek} · 冲突 ${conflicts.length} 组`,
    argsText: '今天 / 48 小时 / 逾期 / 冲突'
  }
}

function execFindConflicts(): ReadResult {
  const { tasks, conflicts } = store.listTasks()
  const byId = new Map(tasks.map((t) => [t.id, t]))
  const pairs = conflicts.map((p) => ({
    a: compactRef(byId.get(p.a)),
    b: compactRef(byId.get(p.b)),
    minutes: p.minutes,
    label: p.label
  }))
  const brief = pairs
    .slice(0, 3)
    .map((p) => `《${p.a.title}》↔《${p.b.title}》（${p.label}）`)
    .join('；')
  return {
    data: { count: pairs.length, pairs },
    summary: pairs.length === 0 ? '没有时间冲突' : `${pairs.length} 组冲突：${brief}${pairs.length > 3 ? ' 等' : ''}`,
    argsText: '未完成且 2 小时内撞车的任务'
  }
}

function execParseTime(args: any): ReadResult {
  const phrase = String(args.phrase || '').trim()
  if (!phrase) throw new Error('phrase 不能为空：请给出要换算的时间短语')
  const parsed = parseDue(phrase, new Date())
  if (!parsed.iso) throw new Error(`无法把「${phrase}」换算成日期：${parsed.reason}`)
  return {
    data: {
      phrase,
      iso: parsed.iso,
      human: fmtHuman(parsed.iso),
      precision: parsed.precision,
      ambiguous: parsed.ambiguous,
      reason: parsed.reason
    },
    summary: `「${phrase}」→ ${fmtHuman(parsed.iso)}${parsed.ambiguous ? `（需确认：${parsed.reason}）` : ''}`,
    argsText: `「${phrase}」`
  }
}

function runReadTool(name: string, args: any): ReadResult {
  switch (name) {
    case 'list_tasks':
      return execListTasks(args)
    case 'week_stats':
      return execWeekStats()
    case 'find_conflicts':
      return execFindConflicts()
    case 'parse_time':
      return execParseTime(args)
    default:
      throw new Error(`没有叫 ${name} 的只读工具`)
  }
}

// ---------------------------------------------------------------------------
// 写工具：先「做计划」生成确认卡内容，用户点确认后才 commit()
// ---------------------------------------------------------------------------

interface WritePlan {
  summary: string
  argsText: string
  changes: { label: string; before: string; after: string }[]
  note?: string
  danger?: boolean
  commit: () => { message: string; data?: any }
}

interface PlannedWrite {
  argsText: string
  plan: WritePlan
}

function describeArgs(name: string, args: any): string {
  switch (name) {
    case 'list_tasks': {
      const parts: string[] = []
      parts.push(args.status === 'done' ? '已完成' : args.status === 'all' ? '全部' : '未完成')
      if (args.course) parts.push(`课程「${args.course}」`)
      if (args.keyword) parts.push(`关键词「${args.keyword}」`)
      if (typeof args.within_hours === 'number' && args.within_hours > 0) parts.push(`${args.within_hours} 小时内截止或已逾期`)
      if (args.limit) parts.push(`最多 ${args.limit} 条`)
      return parts.join(' · ')
    }
    case 'week_stats':
      return ''
    case 'find_conflicts':
      return ''
    case 'parse_time':
      return `「${String(args.phrase || '')}」`
    case 'create_task': {
      const parts = [String(args.title || '未命名')]
      if (args.course) parts.push(String(args.course))
      if (args.due_text) parts.push(`截止「${args.due_text}」`)
      return parts.join(' · ')
    }
    case 'update_task_due':
      return `任务 ${String(args.task_id || '?')} → 截止「${String(args.due_text || '')}」`
    case 'complete_task':
      return `任务 ${String(args.task_id || '?')}`
    case 'delete_task':
      return `任务 ${String(args.task_id || '?')}`
    default:
      return ''
  }
}

function planWriteTool(name: string, args: any): PlannedWrite | { error: string } {
  switch (name) {
    case 'create_task':
      return planCreateTask(args)
    case 'update_task_due':
      return planUpdateTaskDue(args)
    case 'complete_task':
      return planCompleteTask(args)
    case 'delete_task':
      return planDeleteTask(args)
    default:
      return { error: `没有叫 ${name} 的写工具` }
  }
}

function planCreateTask(args: any): PlannedWrite | { error: string } {
  const title = String(args.title || '').trim().replace(/\s+/g, ' ').slice(0, 80)
  if (!title) return { error: 'title 不能为空：请给出要创建的任务名' }
  const course = String(args.course || '').trim().slice(0, 40)
  const location = String(args.location || '').trim().slice(0, 60)
  const dueText = String(args.due_text || '').trim().slice(0, 60)
  let dueAt: string | null = null
  let precision = 'none'
  if (dueText) {
    const parsed = parseDue(dueText, new Date())
    if (!parsed.iso) {
      return {
        error: `无法把「${dueText}」换算成日期：${parsed.reason}。请换成「明天 20:00」「本周五 23:59」「12月25日 23:59」这类写法`
      }
    }
    dueAt = parsed.iso
    precision = parsed.precision
  }
  const kindRaw = String(args.kind || '作业').trim()
  const kind = ['作业', '考试', '实验', '活动', '其他'].includes(kindRaw) ? kindRaw : '作业'
  let effort = Math.round(Number(args.effort_min) || 0)
  if (effort < 0) effort = 0
  if (effort > 480) effort = 480
  const next = String(args.next_action || '').trim().slice(0, 60)

  const changes: { label: string; before: string; after: string }[] = [
    { label: '任务名', before: '（新任务）', after: title }
  ]
  if (course) changes.push({ label: '课程', before: '—', after: course })
  changes.push({
    label: '截止时间',
    before: '—',
    after: dueAt ? `${fmtHuman(dueAt)}（原文「${dueText}」）` : '不设截止时间'
  })
  if (location) changes.push({ label: '地点', before: '—', after: location })

  return {
    argsText: `${title}${course ? ` · ${course}` : ''}${dueText ? ` · 截止「${dueText}」` : ''}`,
    plan: {
      summary: `新建任务《${title}》${dueAt ? `，截止 ${fmtHuman(dueAt)}` : '（不设截止时间）'}`,
      argsText: `${title}${course ? ` · ${course}` : ''}${dueText ? ` · 截止「${dueText}」` : ''}`,
      changes,
      commit: () => {
        const source = store.createSource({ kind: 'manual', fileName: '一句话指挥', content: title })
        const notice = store.createNotice({
          sourceId: source.id,
          course,
          title,
          rawText: `【一句话指挥】${title}${dueText ? `，截止 ${dueText}` : ''}`,
          postedAt: new Date().toISOString()
        })
        const items = store.createItems(notice.id, 'agent', [{
          title,
          course,
          kind,
          due_text: dueText,
          due_at: dueAt,
          precision,
          location,
          evidence: '由课讯哨兵智能体按用户指令创建',
          confidence: 1,
          factors: ['智能体指令 +1.00'],
          steps: [],
          effort_min: effort,
          next_action: next
        }])
        store.confirmNotice(notice.id, items.map((i) => i.id), 'new')
        const task = store.listTasks().tasks.find((t) => t.notice_id === notice.id)
        store.audit('app', notice.id, 'agent_write', { tool: 'create_task', title, due_at: dueAt, taskId: task?.id || '' })
        return {
          message: `已新建任务《${title}》${dueAt ? `，截止 ${fmtHuman(dueAt)}` : ''}`,
          data: { task_id: task?.id || '', title, due_at: dueAt }
        }
      }
    }
  }
}

function planUpdateTaskDue(args: any): PlannedWrite | { error: string } {
  const id = String(args.task_id || '').trim()
  if (!id) return { error: '缺少 task_id：请先用 list_tasks 找到要改的任务' }
  const { tasks } = store.listTasks()
  const task = tasks.find((t) => t.id === id)
  if (!task) {
    return { error: `找不到 id 为「${truncate(id, 20)}」的任务，可能已被删除或 id 不对；请先调用 list_tasks 获取最新的任务 id` }
  }
  if (task.status === 'done') {
    return { error: `《${task.title}》已经标记完成，不能改截止时间；如果用户确实要改，请说明需要先在任务板把它恢复为待办` }
  }
  const dueText = String(args.due_text || '').trim().slice(0, 60)
  if (!dueText) return { error: '缺少 due_text：请给出新的截止时间短语，例如「明天 12:00」' }
  const parsed = parseDue(dueText, new Date())
  if (!parsed.iso) {
    return {
      error: `无法把「${dueText}」换算成日期：${parsed.reason}。请换成「明天 12:00」「本周五 23:59」「12月23日 23:59」这类写法`
    }
  }
  if (parsed.iso === task.due_at) {
    return { error: `《${task.title}》现在的截止时间已经是 ${fmtHuman(task.due_at)}，和「${dueText}」换算结果一样，不需要修改` }
  }
  const beforeHuman = fmtHuman(task.due_at)
  const afterHuman = fmtHuman(parsed.iso)
  const reason = String(args.reason || '').trim().slice(0, 60)
  const changes: { label: string; before: string; after: string }[] = [
    {
      label: '截止时间',
      before: task.due_at ? `${beforeHuman}（${task.due_text || '—'}）` : '未设置',
      after: `${afterHuman}（${dueText}）`
    }
  ]
  if (reason) changes.push({ label: '修改原因', before: '—', after: reason })

  return {
    argsText: `《${truncate(task.title, 18)}》→ 截止「${dueText}」`,
    plan: {
      summary: `把《${task.title}》的截止时间从 ${beforeHuman} 改到 ${afterHuman}`,
      argsText: `《${truncate(task.title, 18)}》→ 截止「${dueText}」`,
      changes,
      note: parsed.ambiguous ? `时间短语有歧义：${parsed.reason}` : undefined,
      commit: () => {
        store.updateTask(task.id, { due_at: parsed.iso, due_text: dueText })
        const after = store.listTasks()
        const conflict = after.tasks.find((t) => t.id === task.id)?.conflict_label || ''
        store.audit('app', task.id, 'agent_write', {
          tool: 'update_task_due',
          taskTitle: task.title,
          before: task.due_at,
          after: parsed.iso,
          due_text: dueText
        })
        let message = `已把《${task.title}》的截止时间从 ${beforeHuman} 改到 ${afterHuman}`
        if (conflict) message += `；注意：${conflict}`
        return { message, data: { task_id: task.id, before: task.due_at, after: parsed.iso, conflict } }
      }
    }
  }
}

function planCompleteTask(args: any): PlannedWrite | { error: string } {
  const id = String(args.task_id || '').trim()
  if (!id) return { error: '缺少 task_id：请先用 list_tasks 找到要完成的任务' }
  const { tasks } = store.listTasks()
  const task = tasks.find((t) => t.id === id)
  if (!task) {
    return { error: `找不到 id 为「${truncate(id, 20)}」的任务，可能已被删除或 id 不对；请先调用 list_tasks 获取最新的任务 id` }
  }
  if (task.status === 'done') {
    return { error: `《${task.title}》已经是完成状态，不需要重复标记` }
  }
  const dueLabel = task.due_at ? fmtHuman(task.due_at) : '未设置截止时间'
  return {
    argsText: `《${truncate(task.title, 20)}》`,
    plan: {
      summary: `把《${task.title}》标记为已完成`,
      argsText: `《${truncate(task.title, 20)}》`,
      changes: [
        {
          label: '状态',
          before: `待办（${task.course || '未标课程'} · 截止 ${dueLabel}）`,
          after: '已完成'
        }
      ],
      commit: () => {
        store.toggleTask(task.id)
        store.audit('app', task.id, 'agent_write', { tool: 'complete_task', title: task.title })
        return { message: `已把《${task.title}》标为已完成`, data: { task_id: task.id, status: 'done' } }
      }
    }
  }
}

function planDeleteTask(args: any): PlannedWrite | { error: string } {
  const id = String(args.task_id || '').trim()
  if (!id) return { error: '缺少 task_id：请先用 list_tasks 找到要删除的任务' }
  const { tasks } = store.listTasks()
  const task = tasks.find((t) => t.id === id)
  if (!task) {
    return { error: `找不到 id 为「${truncate(id, 20)}」的任务，可能已经被删除了；请先调用 list_tasks 核对` }
  }
  const reason = String(args.reason || '').trim().slice(0, 60)
  const detail = `${task.course || '未标课程'} · 截止 ${fmtHuman(task.due_at)}`
  const changes: { label: string; before: string; after: string }[] = [
    { label: '任务', before: `《${task.title}》（${detail}）`, after: '删除，不再显示在任务板' }
  ]
  if (reason) changes.push({ label: '删除原因', before: '—', after: reason })
  return {
    argsText: `《${truncate(task.title, 20)}》`,
    plan: {
      summary: `删除任务《${task.title}》`,
      argsText: `《${truncate(task.title, 20)}》`,
      changes,
      note: '删除后可以在「后台管理 → 审计日志」里查到删除前的完整记录',
      danger: true,
      commit: () => {
        store.deleteTask(task.id)
        store.audit('app', task.id, 'agent_write', { tool: 'delete_task', title: task.title })
        return { message: `已删除《${task.title}》`, data: { task_id: task.id, title: task.title } }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 系统提示词
// ---------------------------------------------------------------------------

function buildSystemPrompt(now: Date): string {
  return `你是「课讯哨兵」桌面应用里的课程任务智能体（Agent）。你可以调用本机工具，替用户查询和修改他自己的课程任务数据。

现在是 ${nowLine(now)}（24 小时制）。用户说“今天 / 明天 / 本周 / 周五”等，都以这个时间为准。

工作规则（必须遵守）：
1. 凡涉及任务、截止时间、冲突、统计的问题，必须先调用工具查真实数据，严禁编造任务名、任务 id、时间、数量。查具体任务用 list_tasks，问整体安排用 week_stats，问撞车用 find_conflicts。
2. 写操作（create_task / update_task_due / complete_task / delete_task）调用后不会立刻生效：应用会把改动做成一张“确认卡”停下来等用户点“确认执行”。在工具结果返回“已执行”之前，不要对用户说“已经改好了”。如果写工具的结果里带有 "user_confirmed": true 且 "ok": true，说明用户已经点过“确认执行”、改动已写入数据库并立即生效：请直接告诉用户已经办好、结果是什么，绝对不要再让用户“点击确认执行 / 确认保存 / 等待确认”。
3. 如果工具结果说用户拒绝了，就说明已经取消，不要再重复调用同一个写操作，直接告诉用户已取消、数据没有改动。
4. 一次只调用一个工具，看到结果后再决定下一步；工具报错时读懂错误，改正参数重试或向用户如实说明。
5. 时间规则：due_text 一律填中文时间短语（如“明天 12:00”“本周五 23:59”“12月25日 23:59”），由应用本地换算成具体日期，你不用自己算；想先核对可调用 parse_time。用户说“提前 / 推迟一天”这类相对变化时，先用 list_tasks 看原截止时间，再算出新的具体日期（写成“12月23日 23:59”）。
6. 用户没提截止时间就不填 due_text，不要瞎编一个。
7. 只做课讯哨兵里的课程任务管理。和任务无关的请求（闲聊、写代码、查天气等）礼貌拒绝，并说明你能帮什么。
8. 收尾回答用简洁中文，2～4 句，必要时用“1. 2. 3.”列点，总字数不超过 140 字，说清楚查到了什么、改了什么、下一步做什么。不要输出 JSON 或代码块，也不要用 Markdown 的 ** 加粗或 # 标题符号（界面按纯文本显示，符号会原样露出来）。

可用工具：只读 list_tasks / week_stats / find_conflicts / parse_time；写操作 create_task / update_task_due / complete_task / delete_task（都会先弹确认卡）。`
}

// ---------------------------------------------------------------------------
// 模型调用（OpenAI 兼容的 tools / tool_calls 协议）
// ---------------------------------------------------------------------------

interface ModelToolCall {
  id: string
  name: string
  arguments: string
}

interface ModelTurn {
  content: string
  toolCalls: ModelToolCall[]
  assistantMessage: any
}

async function callAgentModel(messages: any[], baseUrl: string, model: string, key: string): Promise<ModelTurn> {
  const url = `${baseUrl.replace(/\/+$/, '')}/chat/completions`
  const isKimi = /moonshot|kimi/i.test(baseUrl) || /kimi/i.test(model)
  const baseBody: any = {
    model,
    messages,
    temperature: isKimi ? 1 : 0.1,
    tools: TOOL_DEFS,
    tool_choice: 'auto'
  }
  const fetchOnce = async (body: any): Promise<Response> => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), MODEL_TIMEOUT_MS)
    try {
      return await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify(body),
        signal: controller.signal as any
      })
    } finally {
      clearTimeout(timer)
    }
  }
  try {
    // 网络抖动 / 超时 / 429 限流 / 502~504 网关错误：自动退避重试一次（只是重新问模型，不会动数据）
    let body: any = baseBody
    let retried = false
    let res!: Response
    for (;;) {
      try {
        res = await fetchOnce(body)
      } catch (e) {
        if (!retried) {
          retried = true
          await new Promise((r) => setTimeout(r, 1500))
          continue
        }
        throw e
      }
      if (res.status === 400 && body === baseBody) {
        // 部分兼容接口不接受 tool_choice 或只接受 temperature=1；去掉 tool_choice 再试一次（工具定义保留）
        await res.text().catch(() => '')
        body = { ...baseBody, temperature: 1 }
        delete body.tool_choice
        continue
      }
      if (!retried && (res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504)) {
        await res.text().catch(() => '')
        retried = true
        await new Promise((r) => setTimeout(r, 2500))
        continue
      }
      break
    }
    if (!res.ok) {
      const rawErr = await res.text().catch(() => '')
      // 不把服务商报错里的账户编号、Key 编号原样显示到界面/日志
      const errText = rawErr
        .replace(/ak-[A-Za-z0-9_-]+/gi, 'ak-***')
        .replace(/\b(org|proj)-[A-Za-z0-9]+/gi, '$1-***')
      const unsupported = res.status === 400 && /tool|function/i.test(errText)
      const hint =
        res.status === 401
          ? 'API Key 无效或已过期'
          : res.status === 429
            ? '请求过于频繁，请稍后再试'
            : res.status === 404
              ? '接口地址不对，请检查 Base URL（通常以 /v1 结尾）'
              : unsupported
                ? '当前模型接口不支持工具调用（tools），请在设置里换一个支持 function calling 的模型'
                : `模型服务返回 ${res.status}`
      throw new Error(`${hint}${errText ? `：${errText.slice(0, 160)}` : ''}`)
    }
    const data: any = await res.json()
    const msg = data?.choices?.[0]?.message
    if (!msg) throw new Error('模型返回格式不对：缺少 choices[0].message')

    let content = ''
    if (typeof msg.content === 'string') content = msg.content
    else if (Array.isArray(msg.content)) {
      content = msg.content.map((p: any) => (typeof p === 'string' ? p : p?.text || '')).join('')
    }
    const rawCalls: any[] = Array.isArray(msg.tool_calls) ? msg.tool_calls : []
    const toolCalls: ModelToolCall[] = rawCalls
      .map((tc: any, i: number) => ({
        id: String(tc.id || `call_${Date.now().toString(36)}_${i}`),
        name: String(tc.function?.name || tc.name || ''),
        arguments: typeof tc.function?.arguments === 'string' ? tc.function.arguments : JSON.stringify(tc.function?.arguments ?? {})
      }))
      .filter((c) => !!c.name)

    const assistantMessage: any = { role: 'assistant', content: content || null }
    if (toolCalls.length) {
      // 原样回填给下一轮请求，满足 OpenAI 兼容协议的 tool_calls 校验
      assistantMessage.tool_calls = toolCalls.map((c) => ({
        id: c.id,
        type: 'function',
        function: { name: c.name, arguments: c.arguments }
      }))
    }
    if (!content && !toolCalls.length) throw new Error('模型返回了空消息')
    return { content, toolCalls, assistantMessage }
  } catch (e: any) {
    if (e?.name === 'AbortError') throw new Error('模型响应超时（120 秒，已自动重试 1 次），请稍后再试')
    throw e
  }
}

function parseArgs(raw: string): { ok: boolean; args?: any; error?: string } {
  const s = String(raw || '').trim()
  if (!s) return { ok: true, args: {} }
  try {
    const v = JSON.parse(s)
    if (!v || typeof v !== 'object' || Array.isArray(v)) return { ok: false, error: '工具参数必须是一个 JSON 对象' }
    return { ok: true, args: v }
  } catch {
    return { ok: false, error: '工具参数不是合法 JSON' }
  }
}

// ---------------------------------------------------------------------------
// 会话（一次「一句话指挥」= 一个 session；写操作确认前后共用同一会话）
// ---------------------------------------------------------------------------

interface PendingState {
  actionId: string
  stepId: string
  call: ModelToolCall
  plan: WritePlan
}

interface AgentSession {
  id: string
  accountId: string
  input: string
  baseUrl: string
  model: string
  messages: any[]
  steps: AgentStep[]
  queue: ModelToolCall[]
  pending?: PendingState
  phase: 'running' | 'awaiting_confirm' | 'done' | 'cancelled' | 'error'
  answer?: string
  error?: string
  writes: number
  rounds: number
  inputChars: number
  startedAt: number
  lastTouchAt: number
  activeMs: number
  timerStart?: number
  runId?: string
  finalized: boolean
  finishedAt?: number
}

const sessions = new Map<string, AgentSession>()
let latestSessionId: string | null = null

function tickStart(s: AgentSession): void {
  s.timerStart = Date.now()
}

function tickStop(s: AgentSession): void {
  if (s.timerStart) {
    s.activeMs += Date.now() - s.timerStart
    s.timerStart = undefined
  }
}

function currentLatency(s: AgentSession): number {
  return s.activeMs + (s.timerStart ? Date.now() - s.timerStart : 0)
}

function finalize(s: AgentSession): void {
  if (s.finalized) return
  s.finalized = true
  s.finishedAt = Date.now()
  latestSessionId = s.id
  try {
    const runId = store.logAiRun({
      noticeId: null,
      provider: s.baseUrl,
      model: s.model,
      mode: 'agent',
      promptVersion: AGENT_PROMPT_VERSION,
      inputChars: s.inputChars,
      output: {
        input: s.input,
        answer: s.answer || '',
        writes: s.writes,
        steps: s.steps.map((x) => ({ tool: x.tool, argsText: x.argsText, result: x.result, status: x.status }))
      },
      status: s.phase === 'done' ? 'success' : s.phase,
      error: s.error || '',
      latencyMs: Math.round(currentLatency(s))
    })
    s.runId = runId
    store.audit('app', s.id, 'ai_agent', {
      input: s.input.slice(0, 80),
      status: s.phase,
      steps: s.steps.length,
      writes: s.writes,
      model: s.model,
      runId
    })
  } catch (e) {
    console.error('[agent:finalize]', e)
  }
  pruneSessions()
}

function pruneSessions(): void {
  if (sessions.size <= 6) return
  const arr = [...sessions.values()].sort((a, b) => a.startedAt - b.startedAt)
  for (const s of arr) {
    if (sessions.size <= 6) break
    if (s.phase !== 'running' && s.phase !== 'awaiting_confirm') sessions.delete(s.id)
  }
}

function failSession(s: AgentSession, message: string): void {
  if (s.pending) {
    const st = s.steps.find((x) => x.id === s.pending!.stepId)
    if (st && st.status === 'pending') {
      st.status = 'error'
      st.result = '没有执行'
    }
  }
  s.pending = undefined
  s.error = message
  s.phase = 'error'
  finalize(s)
}

function cancelSession(s: AgentSession, message: string): void {
  if (s.pending) {
    const st = s.steps.find((x) => x.id === s.pending!.stepId)
    if (st && st.status === 'pending') {
      st.status = 'denied'
      st.result = message
    }
  }
  s.pending = undefined
  s.phase = 'cancelled'
  s.answer = message
  finalize(s)
}

function expireIfStale(s: AgentSession): boolean {
  if (s.phase === 'awaiting_confirm' && Date.now() - s.lastTouchAt > PENDING_TTL_MS) {
    if (s.pending) {
      const st = s.steps.find((x) => x.id === s.pending!.stepId)
      if (st) {
        st.status = 'error'
        st.result = '确认超时，未执行'
      }
    }
    s.pending = undefined
    s.error = '确认卡超过 15 分钟已失效，这次改动没有执行。'
    s.phase = 'error'
    finalize(s)
    return true
  }
  return false
}

function snapshot(s: AgentSession): AgentRunResult {
  const status: AgentRunResult['status'] =
    s.phase === 'awaiting_confirm'
      ? 'awaiting_confirm'
      : s.phase === 'done'
        ? 'done'
        : s.phase === 'cancelled'
          ? 'cancelled'
          : s.phase === 'error'
            ? 'error'
            : 'running'
  return {
    id: s.id,
    status,
    input: s.input,
    model: s.model,
    provider: s.baseUrl,
    latencyMs: Math.round(currentLatency(s)),
    steps: s.steps.map((x) => ({ ...x })),
    pending: s.pending
      ? {
          id: s.pending.actionId,
          tool: s.pending.call.name,
          title: TOOL_META[s.pending.call.name]?.title || s.pending.call.name,
          summary: s.pending.plan.summary,
          changes: s.pending.plan.changes,
          note: s.pending.plan.note,
          danger: s.pending.plan.danger
        }
      : undefined,
    answer: s.answer,
    error: s.error,
    runId: s.runId,
    writes: s.writes
  }
}

// ---------------------------------------------------------------------------
// Agent 主循环：模型 → 工具 → 模型 → … → 收尾（或停在确认卡）
// ---------------------------------------------------------------------------

async function advance(s: AgentSession): Promise<AgentRunResult> {
  try {
    while (true) {
      // 1) 先把（上一步模型返回的）工具调用队列处理完
      if (s.queue.length > 0) {
        const call = s.queue[0]
        const meta = TOOL_META[call.name]

        if (WRITE_TOOLS.has(call.name)) {
          const parsed = parseArgs(call.arguments)
          if (!parsed.ok) {
            s.queue.shift()
            const result = `参数有误：${parsed.error}，这一步没有执行`
            s.steps.push({
              id: uid(),
              tool: call.name,
              title: meta?.title || call.name,
              argsText: '',
              result,
              status: 'error',
              read: false,
              at: Date.now()
            })
            s.messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify({ ok: false, error: result }) })
            continue
          }
          const planned = planWriteTool(call.name, parsed.args)
          if ('error' in planned) {
            s.queue.shift()
            s.steps.push({
              id: uid(),
              tool: call.name,
              title: meta?.title || call.name,
              argsText: describeArgs(call.name, parsed.args),
              result: planned.error,
              status: 'error',
              read: false,
              at: Date.now()
            })
            s.messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify({ ok: false, error: planned.error }) })
            continue
          }
          // 写操作：不执行，停在确认卡上等用户点按钮
          const step: AgentStep = {
            id: uid(),
            tool: call.name,
            title: meta?.title || call.name,
            argsText: planned.argsText,
            result: planned.plan.summary,
            status: 'pending',
            read: false,
            at: Date.now()
          }
          s.steps.push(step)
          s.pending = { actionId: uid(), stepId: step.id, call, plan: planned.plan }
          s.phase = 'awaiting_confirm'
          s.lastTouchAt = Date.now()
          return snapshot(s)
        }

        // 只读工具：直接执行
        s.queue.shift()
        const parsed = parseArgs(call.arguments)
        let payload: any
        if (!parsed.ok) {
          const result = `参数有误：${parsed.error}`
          s.steps.push({
            id: uid(),
            tool: call.name,
            title: meta?.title || call.name,
            argsText: '',
            result,
            status: 'error',
            read: true,
            at: Date.now()
          })
          payload = { ok: false, error: result }
        } else if (!meta) {
          const result = `未知工具：${call.name}`
          s.steps.push({
            id: uid(),
            tool: call.name,
            title: call.name,
            argsText: '',
            result,
            status: 'error',
            read: true,
            at: Date.now()
          })
          payload = { ok: false, error: `没有 ${call.name} 这个工具，可用工具：${Object.keys(TOOL_META).join('、')}` }
        } else {
          try {
            const r = runReadTool(call.name, parsed.args)
            s.steps.push({
              id: uid(),
              tool: call.name,
              title: meta.title,
              argsText: r.argsText !== undefined ? r.argsText : describeArgs(call.name, parsed.args),
              result: r.summary,
              status: 'ok',
              read: true,
              at: Date.now()
            })
            payload = { ok: true, ...r.data }
          } catch (e: any) {
            const result = `失败：${e?.message || '工具执行出错'}`
            s.steps.push({
              id: uid(),
              tool: call.name,
              title: meta.title,
              argsText: describeArgs(call.name, parsed.args),
              result,
              status: 'error',
              read: true,
              at: Date.now()
            })
            payload = { ok: false, error: e?.message || '工具执行出错' }
          }
        }
        s.messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(payload) })
        continue
      }

      // 2) 队列空了：请模型决定下一步（调工具还是收尾）
      if (s.rounds >= MAX_ROUNDS) {
        failSession(s, `这件事需要的步骤太多（超过 ${MAX_ROUNDS} 步），我先停在这里；已经确认过的改动不受影响，没确认的没有写入。`)
        return snapshot(s)
      }
      const key = getApiKey()
      if (!key) throw new Error('还没有配置模型 API Key，请到「设置 → AI 识别」里填写。')
      s.rounds++
      tickStart(s)
      let turn: ModelTurn
      try {
        turn = await callAgentModel(s.messages, s.baseUrl, s.model, key)
      } finally {
        tickStop(s)
      }
      s.messages.push(turn.assistantMessage)
      if (turn.toolCalls.length) {
        s.queue.push(...turn.toolCalls)
        continue
      }
      s.answer = turn.content.trim()
      s.phase = 'done'
      finalize(s)
      return snapshot(s)
    }
  } catch (e: any) {
    tickStop(s)
    failSession(s, e?.message || '智能体运行出错')
    return snapshot(s)
  }
}

// ---------------------------------------------------------------------------
// 对外入口（IPC 调用）
// ---------------------------------------------------------------------------

/** 首页「一句话指挥」：新建一次智能体会话并跑到收尾或第一张确认卡 */
export async function runAgent(instructionIn: string): Promise<AgentRunResult> {
  const instruction = String(instructionIn || '').trim()
  if (!instruction) throw new Error('先输入一句要做什么吧。')
  if (instruction.length > 500) throw new Error('一句话指令太长了（最多 500 字），请精简一下。')

  const settings = readSettings()
  const key = getApiKey()
  if (!key) {
    throw new Error('还没有配置模型 API Key。智能体要靠模型决定下一步，请到「设置 → AI 识别」里填写后再试。')
  }
  const accountId = authState().selectedId || ''

  // 同一时间只保留一条活跃指令：旧确认卡自动作废
  for (const old of [...sessions.values()]) {
    if (old.phase === 'awaiting_confirm' || old.phase === 'running') {
      cancelSession(old, '被你刚发的新指令替代了，这一步没有执行。')
    }
  }

  const now = new Date()
  const s: AgentSession = {
    id: uid(),
    accountId,
    input: instruction,
    baseUrl: settings.baseUrl,
    model: settings.model,
    messages: [
      { role: 'system', content: buildSystemPrompt(now) },
      { role: 'user', content: `用户指令：${instruction}` }
    ],
    steps: [],
    queue: [],
    phase: 'running',
    writes: 0,
    rounds: 0,
    inputChars: instruction.length,
    startedAt: Date.now(),
    lastTouchAt: Date.now(),
    activeMs: 0,
    finalized: false
  }
  sessions.set(s.id, s)
  latestSessionId = s.id
  pruneSessions()
  return await advance(s)
}

/** 用户在确认卡上点「确认执行 / 不执行」后，继续同一会话 */
export async function confirmAgent(runId: string, approve: boolean): Promise<AgentRunResult> {
  const s = sessions.get(String(runId || ''))
  if (!s) throw new Error('这次确认已经失效，请重新说一句指令。')
  if (s.accountId !== (authState().selectedId || '')) {
    cancelSession(s, '登录账户已切换，这次确认已失效。')
    throw new Error('当前登录账户已切换，这次确认已失效，请重新下指令。')
  }
  if (expireIfStale(s)) return snapshot(s)
  if (s.phase !== 'awaiting_confirm' || !s.pending) throw new Error('这次确认已经处理过了，不需要重复点击。')

  const pending = s.pending
  const step = s.steps.find((x) => x.id === pending.stepId)
  s.queue.shift()
  s.pending = undefined
  s.phase = 'running'
  s.lastTouchAt = Date.now()

  if (approve) {
    tickStart(s)
    try {
      const res = pending.plan.commit()
      s.writes++
      if (step) {
        step.status = 'ok'
        step.result = res.message
      }
      s.messages.push({
        role: 'tool',
        tool_call_id: pending.call.id,
        content: JSON.stringify({
          ok: true,
          user_confirmed: true,
          executed: true,
          message: res.message,
          note: '用户已经点了“确认执行”，改动已写入数据库并立即生效。回答时直接说已经办好、结果是什么，绝对不要再让用户点击确认或说“待确认”。',
          ...(res.data || {})
        })
      })
    } catch (e: any) {
      const msg = `执行失败：${e?.message || '未知错误'}`
      if (step) {
        step.status = 'error'
        step.result = msg
      }
      s.messages.push({
        role: 'tool',
        tool_call_id: pending.call.id,
        content: JSON.stringify({ ok: false, error: msg })
      })
    } finally {
      tickStop(s)
    }
  } else {
    if (step) {
      step.status = 'denied'
      step.result = '你点了“不执行”，这一步没有改动任何数据'
    }
    s.messages.push({
      role: 'tool',
      tool_call_id: pending.call.id,
      content: JSON.stringify({
        ok: false,
        denied: true,
        error: '用户拒绝执行这次写操作，没有做任何改动。请不要重复调用同一个工具，用一两句话告诉用户已取消。'
      })
    })
  }
  return await advance(s)
}

/** 首页重新挂载时恢复最近一次指挥结果 / 还没点的确认卡 */
export function agentState(): AgentRunResult | null {
  if (!latestSessionId) return null
  const s = sessions.get(latestSessionId)
  if (!s) return null
  if (s.accountId !== (authState().selectedId || '')) return null
  expireIfStale(s)
  if (
    (s.phase === 'done' || s.phase === 'cancelled' || s.phase === 'error') &&
    Date.now() - (s.finishedAt || s.lastTouchAt) > HISTORY_KEEP_MS
  ) {
    return null
  }
  return snapshot(s)
}

/** 退出登录 / 切换账户时调用：作废所有未完成的确认卡，避免串号写库 */
export function resetAgentSessions(): void {
  for (const s of [...sessions.values()]) {
    if (s.phase === 'awaiting_confirm' || s.phase === 'running') {
      cancelSession(s, '登录状态已变化，这一步没有执行。')
    }
  }
  latestSessionId = null
}
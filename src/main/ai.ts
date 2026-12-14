import { parseDue, fmt } from './timeparse'
import { scoreConfidence, ExtractedDraft } from './logic'
import { getApiKey, readSettings } from './settings'

export const PROMPT_VERSION = 'cs-extract-v2.0'
export const PLAN_PROMPT_VERSION = 'cs-plan-v1.0'

export interface AiItem extends ExtractedDraft {
  due_at: string | null
  precision: string
  confidence: number
  factors: string[]
  ambiguous: boolean
  reason: string
  /** 模型给出的执行拆解；没有模型就没有这一步，不做本地规则兜底 */
  steps: string[]
  effort_min: number
  next_action: string
}

export interface AiResult {
  mode: 'live'
  provider: string
  model: string
  latencyMs: number
  summary: string
  items: AiItem[]
  raw?: string
}

const SYSTEM_PROMPT = `你是一个课程通知信息抽取与执行拆解器，服务对象是同时处理多门课通知的大学生。
你要做两件事：先把通知原文里的任务要素原样抽出来，再把每条任务拆成能直接动手的步骤。

必须遵守：
1. 只抽取原文明确写出的任务，不要补充原文没有的信息，不要编造。
2. due_text 必须从原文原样摘抄时间短语（例如"本周五 23:59""下周三下午 3:00"），禁止换算成具体日期，禁止改写。
3. 一条通知可能包含多个任务；没有可执行任务的（纯提醒、纯闲聊）返回空数组。
4. 不确定的字段一律返回空字符串，不要猜。
5. 改期类通知（出现"改到/调整为/推迟到"）原文通常有两个时间：due_text 只摘"改期之后的新时间"，不要摘原时间。
6. steps 必须是 2-4 条按顺序执行的具体动作，每条 6-24 字，动词开头；要引用原文里的题号、章节、平台、地点等细节，不要写"打开电脑""认真完成"这种空话。
7. effort_min 是这条任务预计要花的分钟数，取 5 到 480 的整数；根据任务类型和原文工作量估，不要为了好看乱写；拿不准给 30。
8. next_action 是现在马上能做的第一个动作，一句话，必须和 steps 的第一条一致或更具体。
9. 所有内容用中文；只输出 JSON，不要输出 markdown 代码块，不要输出解释。

输出结构：
{"course":"课程名，没有则空","summary":"一句话概括这条通知","items":[{"title":"动词开头的任务名","kind":"作业|考试|实验|活动|其他","due_text":"原文时间短语","location":"地点，没有则空","evidence":"原文中支持这条任务的那一句话，必须原样摘抄","effort_min":45,"steps":["先做 P78 的 3.5-3.8","再做 3.9-3.12 并核对答案","把作业本装进书包，周三课上交"],"next_action":"翻到 P78，先做 3.5-3.8"}]}`

function stripFence(text: string): string {
  return text.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim()
}

function extractJson(text: string): any {
  const cleaned = stripFence(text)
  try {
    return JSON.parse(cleaned)
  } catch {
    const start = cleaned.indexOf('{')
    const end = cleaned.lastIndexOf('}')
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1))
    }
    throw new Error('模型返回的不是合法 JSON')
  }
}

function normalizeSteps(value: any): string[] {
  const raw = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(/\n|；|;/)
      : []
  return raw
    .map((s) => String(s || '').replace(/^\s*(?:[-*·]|\d+[.、)])\s*/, '').trim())
    .filter((s) => s.length >= 4)
    .slice(0, 4)
}

function clampEffort(value: any): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return 0
  return Math.max(5, Math.min(480, Math.round(n)))
}

async function callChat(messages: any[], baseUrl: string, model: string, key: string, timeoutMs = 45000, jsonMode = true): Promise<string> {
  const url = `${baseUrl.replace(/\/+$/, '')}/chat/completions`
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const isKimi = /moonshot|kimi/i.test(baseUrl) || /kimi/i.test(model)
    const body: any = {
      model,
      messages,
      temperature: isKimi ? 1 : 0.1
    }
    if (jsonMode) body.response_format = { type: 'json_object' }
    let res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
      signal: controller.signal as any
    })
    if (res.status === 400) {
      // 部分兼容服务不支持 response_format，或只接受 temperature=1；退一步再试
      body.temperature = 1
      delete body.response_format
      res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify(body),
        signal: controller.signal as any
      })
    }
    if (!res.ok) {
      const errText = await res.text().catch(() => '')
      const hint =
        res.status === 401 ? 'API Key 无效或已过期' :
        res.status === 429 ? '请求过于频繁，请稍后再试' :
        res.status === 404 ? '接口地址不对，请检查 Base URL（通常以 /v1 结尾）' :
        `模型服务返回 ${res.status}`
      throw new Error(`${hint}${errText ? `：${errText.slice(0, 160)}` : ''}`)
    }
    const data: any = await res.json()
    const content = data?.choices?.[0]?.message?.content
    if (!content) throw new Error('模型返回内容为空')
    return content
  } finally {
    clearTimeout(timer)
  }
}

export async function extractNotice(rawText: string, postedAt?: string): Promise<AiResult> {
  const settings = readSettings()
  const key = getApiKey()
  const anchor = postedAt ? new Date(postedAt) : new Date()

  if (!key) {
    throw new Error('还没有配置模型 API Key。课讯哨兵的主线是 AI 解析通知，未配置模型就无法生成任务。请到「设置 → AI 识别」里填写。')
  }

  const t0 = Date.now()
  const userPrompt = `基准时间（用于理解"本周""明天"等相对说法，不要把它当成任务时间）：${fmt(anchor)}\n\n通知原文：\n${rawText}`

  let content = ''
  let lastError: any = null
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      content = await callChat(
        [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userPrompt }
        ],
        settings.baseUrl,
        settings.model,
        key
      )
      break
    } catch (e: any) {
      lastError = e
      if (attempt === 1) throw lastError
    }
  }

  const json = extractJson(content)
  const course = typeof json.course === 'string' ? json.course.trim() : ''
  const rawItems: any[] = Array.isArray(json.items) ? json.items : []

  const items: AiItem[] = rawItems.slice(0, 6).map((it) => {
    const draft: ExtractedDraft = {
      title: String(it.title || '').trim(),
      course: String(it.course || course || '').trim(),
      kind: String(it.kind || '作业').trim(),
      due_text: String(it.due_text || '').trim(),
      location: String(it.location || '').trim(),
      evidence: String(it.evidence || '').trim()
    }
    const parsed = parseDue(draft.due_text, anchor)
    const scored = scoreConfidence(draft, parsed, rawText)
    const steps = normalizeSteps(it.steps)
    return {
      ...draft,
      due_at: parsed.iso,
      precision: parsed.precision,
      confidence: scored.score,
      factors: scored.factors,
      ambiguous: parsed.ambiguous,
      reason: parsed.reason,
      steps,
      effort_min: clampEffort(it.effort_min),
      next_action: String(it.next_action || steps[0] || '').trim()
    }
  })

  return {
    mode: 'live',
    provider: settings.baseUrl,
    model: settings.model,
    latencyMs: Date.now() - t0,
    summary: String(json.summary || '').trim(),
    items,
    raw: content
  }
}

export async function summarizeWeek(stats: any): Promise<{ mode: string; text: string }> {
  const settings = readSettings()
  const key = getApiKey()

  const fallback = () => {
    const parts: string[] = []
    parts.push(`本周新增 ${stats.createdThisWeek} 项任务，完成 ${stats.doneThisWeek} 项，还有 ${stats.open} 项待办。`)
    if (stats.overdue > 0) parts.push(`有 ${stats.overdue} 项已经过了截止时间，建议先处理。`)
    if (stats.conflictCount > 0) parts.push(`检测到 ${stats.conflictCount} 组时间冲突，集中在这两天。`)
    else parts.push('目前没有时间冲突。')
    parts.push(stats.soon > 0 ? `未来 48 小时有 ${stats.soon} 项要交，别忘了。` : '未来 48 小时比较轻松。')
    return parts.join('')
  }

  if (!key) {
    return { mode: 'demo', text: fallback() }
  }

  try {
    const content = await callChat(
      [
        {
          role: 'system',
          content: '你是大学生的时间管理助理。根据统计数据写 3 句话的本周复盘：第一句说本周完成了什么或有什么进展，第二句指出最需要关注的风险（逾期、冲突或临期），第三句给下周一个具体动作。语气像一个靠谱的学长，不要用列表，不要夸张，总字数不超过 120 字。只输出正文。'
        },
        { role: 'user', content: JSON.stringify(stats) }
      ],
      settings.baseUrl,
      settings.model,
      key,
      30000,
      false
    )
    return { mode: 'live', text: stripFence(content).trim() }
  } catch (e: any) {
    return { mode: 'demo', text: `${fallback()}（模型调用失败，以上为本地统计：${e.message}）` }
  }
}

export interface TonightTaskInput {
  id: string
  title: string
  course: string
  due_at: string | null
  due_text: string
  ai_effort_min: number
  ai_next_action: string
  conflict_label?: string
}

export interface TonightBlock {
  start: string
  end: string
  taskId: string
  title: string
  action: string
  reason: string
}

export interface TonightPlan {
  mode: 'live'
  provider: string
  model: string
  latencyMs: number
  headline: string
  blocks: TonightBlock[]
  closing: string
  raw?: string
}

function minuteLabel(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function parseClock(text: string): number | null {
  const m = String(text || '').match(/^(\d{1,2}):(\d{2})$/)
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 23 || min > 59) return null
  return h * 60 + min
}

/**
 * 今晚冲刺计划：模型只负责在给定时间窗里排顺序，任务标题和 id 必须来自本地任务表，
 * 时间窗合法性、是否重叠由代码再校验，避免模型编造任务或排到半夜。
 */
export async function planTonight(tasks: TonightTaskInput[], availableMin = 120): Promise<TonightPlan> {
  const settings = readSettings()
  const key = getApiKey()
  if (!key) {
    throw new Error('还没有配置模型 API Key。今晚的冲刺计划需要模型来排；请到「设置 → AI 识别」填好再回来。')
  }

  const minutes = Math.max(30, Math.min(360, Math.round(Number(availableMin) || 120)))
  const now = new Date()
  const start = new Date(now)
  start.setSeconds(0, 0)
  start.setMinutes(Math.ceil(start.getMinutes() / 5) * 5)
  const end = new Date(start.getTime() + minutes * 60000)
  const startLabel = minuteLabel(start)
  const endLabel = minuteLabel(end)

  const candidates = tasks
    .filter((t) => t.title)
    .slice(0, 10)
    .map((t) => ({
      id: t.id,
      title: t.title,
      course: t.course,
      due_at: t.due_at,
      due_text: t.due_text,
      预计分钟: t.ai_effort_min || 30,
      现在先做: t.ai_next_action || '',
      冲突: t.conflict_label || ''
    }))

  if (!candidates.length) throw new Error('当前没有可排的待办任务，先导入一条通知吧。')

  const prompt = `现在时间是 ${fmt(now)}。用户今晚从 ${startLabel} 到 ${endLabel} 一共能投入 ${minutes} 分钟。
下面是本地任务表里的未完成任务（只能从这些任务里选，不能编造）：
${JSON.stringify(candidates, null, 2)}

请排一个现实可执行的时间块计划，要求：
1. 只输出 JSON，不要 markdown，不要解释。
2. blocks 排 2-4 个任务块，必须从 ${startLabel} 开始，最后一个 end 不超过 ${endLabel}；块与块不要重叠。
3. 每块大于 10 分钟、小于 ${minutes} 分钟；优先排截止近、冲突、耗时长的任务。
4. task_id 必须使用给定 id；title 必须使用给定 title；action 写这一块具体做什么（引用题号、章节、平台等），reason 写为什么现在做它（一句话）。
5. 如果任务总耗时超过可用时间，只排最关键的部分，不要硬塞；closing 用一句话说没排完的怎么办。
6. headline 是一句今晚的总策略，不超过 30 字。

输出结构：
{"headline":"今晚先啃最急的，再补报告","blocks":[{"start":"${startLabel}","end":"20:40","task_id":"任务id","title":"任务名","action":"翻开 P78 做 3.5-3.8","reason":"明天 18:00 截止，先起头"}],"closing":"报告开头没排进去，明早先写 200 字。"}`

  const t0 = Date.now()
  const content = await callChat(
    [
      { role: 'system', content: '你是大学生的时间管理教练。你只排给定任务，不编造任务，不替用户改截止时间。' },
      { role: 'user', content: prompt }
    ],
    settings.baseUrl,
    settings.model,
    key,
    45000,
    true
  )

  const json = extractJson(stripFence(content))
  const headline = String(json.headline || '').trim()
  const closing = String(json.closing || '').trim()
  const rawBlocks: any[] = Array.isArray(json.blocks) ? json.blocks : []
  const byId = new Map(candidates.map((t) => [t.id, t]))
  const blocks: TonightBlock[] = []

  for (const b of rawBlocks) {
    const taskId = String(b.task_id || '').trim()
    const task = byId.get(taskId)
    if (!task) continue
    const bs = parseClock(String(b.start || ''))
    const be = parseClock(String(b.end || ''))
    if (bs === null || be === null || be <= bs) continue
    const windowStart = parseClock(startLabel)!
    const windowEnd = windowStart + minutes
    if (bs < windowStart || be > windowEnd) continue
    const action = String(b.action || '').trim()
    if (!action) continue
    if (blocks.some((x) => {
      const xs = parseClock(x.start)!
      const xe = parseClock(x.end)!
      return bs < xe && be > xs
    })) continue
    blocks.push({
      start: String(b.start).padStart(5, '0'),
      end: String(b.end).padStart(5, '0'),
      taskId,
      title: task.title,
      action,
      reason: String(b.reason || '').trim()
    })
  }

  blocks.sort((a, b) => a.start.localeCompare(b.start))
  if (!blocks.length) throw new Error('模型没有排出可用的时间块，请点“重新生成”再试一次。')

  return {
    mode: 'live',
    provider: settings.baseUrl,
    model: settings.model,
    latencyMs: Date.now() - t0,
    headline,
    blocks: blocks.slice(0, 4),
    closing,
    raw: content
  }
}

export async function testConnection(): Promise<{ ok: boolean; message: string; latencyMs: number; model?: string }> {
  const settings = readSettings()
  const key = getApiKey()
  if (!key) return { ok: false, message: '还没有填写 API Key', latencyMs: 0 }
  const t0 = Date.now()
  try {
    const content = await callChat(
      [{ role: 'user', content: '只回复两个字：可用' }],
      settings.baseUrl,
      settings.model,
      key,
      20000,
      false
    )
    return { ok: true, message: `连接成功：${content.slice(0, 20)}`, latencyMs: Date.now() - t0, model: settings.model }
  } catch (e: any) {
    return { ok: false, message: e.message || '连接失败', latencyMs: 0 }
  }
}

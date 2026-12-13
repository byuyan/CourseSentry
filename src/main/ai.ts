import { parseDue, hasLooseTimeWord, fmt } from './timeparse'
import { scoreConfidence, ExtractedDraft } from './logic'
import { getApiKey, readSettings } from './settings'

export const PROMPT_VERSION = 'cs-extract-v1.2'

export interface AiItem extends ExtractedDraft {
  due_at: string | null
  precision: string
  confidence: number
  factors: string[]
  ambiguous: boolean
  reason: string
}

export interface AiResult {
  mode: 'live' | 'demo'
  provider: string
  model: string
  latencyMs: number
  summary: string
  items: AiItem[]
  raw?: string
}

const SYSTEM_PROMPT = `你是一个课程通知信息抽取器，服务对象是同时处理多门课通知的大学生。
你只做一件事：把通知原文里的任务要素抽取成 JSON，不做任何日期换算，不做任何推测。

必须遵守：
1. 只抽取原文明确写出的任务，不要补充原文没有的信息，不要编造。
2. due_text 必须从原文原样摘抄时间短语（例如"本周五 23:59""下周三下午 3:00"），禁止换算成具体日期，禁止改写。
3. 一条通知可能包含多个任务；没有可执行任务的（纯提醒、纯闲聊）返回空数组。
4. 不确定的字段一律返回空字符串，不要猜。
5. 改期类通知（出现"改到/调整为/推迟到"）原文通常有两个时间：due_text 只摘"改期之后的新时间"，不要摘原时间。
6. 只输出 JSON，不要输出 markdown 代码块，不要输出解释。

输出结构：
{"course":"课程名，没有则空","summary":"一句话概括这条通知","items":[{"title":"动词开头的任务名","kind":"作业|考试|实验|活动|其他","due_text":"原文时间短语","location":"地点，没有则空","evidence":"原文中支持这条任务的那一句话，必须原样摘抄"}]}`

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

/** 演示模式：不联网的规则抽取器。界面上会明确标注"演示模式"，正式识别请配置模型。 */
function ruleExtract(rawText: string, anchor: Date): AiResult {
  const t0 = Date.now()
  const raw = (rawText || '').replace(/\r/g, '').replace(/([^\n])\n(?!\n)/g, '$1')
  // 截图 OCR 会把手机状态栏、群名片一起读进来；从第一个"像通知开头"的位置截断
  const head = raw.search(/【[^】]{2,20}】|各位同学|同学们|老师好|通知[:：]/)
  const text = head > 0 ? raw.slice(head) : raw
  const plain = text.replace(/^[@＠]\S+\s*/, '')

  const courseMatch =
    text.match(/【([^】]{2,20})】/) ||
    plain.match(/(?:^|[，。；\s])([\u4e00-\u9fa5]{2,12})(?:课程|这门课)/) ||
    plain.match(/^([\u4e00-\u9fa5]{2,12})(?:课程|课)/)
  const course = courseMatch ? courseMatch[1].trim() : ''

  const TIME_SRC = [
    '(?:(?:本|这|下下|下)?(?:周|星期|礼拜)[一二三四五六日天1-7](?:上午|下午|晚上|中午|凌晨)?\\s*\\d{1,2}\\s*[:：点]\\s*\\d{0,2}\\s*分?)',
    '(?:(?:本|这|下下|下)?(?:周|星期|礼拜)[一二三四五六日天1-7](?:上午|下午|晚上|中午|凌晨)?)',
    '(?:\\d{4}\\s*年\\s*)?\\d{1,2}\\s*月\\s*\\d{1,2}\\s*[日号](?:\\s*(?:上午|下午|晚上|中午)?\\s*\\d{1,2}\\s*[:：点]\\s*\\d{0,2}\\s*分?)?',
    '(?:(?:今|明|后|大后)天(?:上午|下午|晚上|中午)?\\s*\\d{1,2}\\s*[:：点]\\s*\\d{0,2}\\s*分?)',
    '(?:(?:今|明|后|大后)天)',
    '(?:(?:今晚|明晚))'
  ].join('|')
  const TIME_RE = new RegExp(TIME_SRC, 'g')

  const sentences = text
    .split(/[。；;\n]/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6)

  const actionRe = /提交|交|截止|考试|上机|实验|作业|报告|讲座|开会|会议|答辩|展示|汇报|签到|报名|领取|上传|参加/
  const rescheduleRe = /改到|改至|改为|调整到|调整至|推迟到|延到|提前到/
  const items: AiItem[] = []

  for (const sentence of sentences) {
    // 改期通知：原文里有两个时间，真正要用的是"改到之后"的那个
    const isReschedule = rescheduleRe.test(sentence)
    let scope = sentence
    if (isReschedule) {
      const idx = sentence.search(rescheduleRe)
      if (idx >= 0) scope = sentence.slice(idx)
    }

    TIME_RE.lastIndex = 0
    let timeMatch = TIME_RE.exec(scope)
    if (!timeMatch) {
      TIME_RE.lastIndex = 0
      timeMatch = TIME_RE.exec(sentence)
    }
    const isAction = actionRe.test(sentence)
    if (!timeMatch || !isAction) continue
    if (items.length >= 4) break

    const dueText = timeMatch[0].replace(/\s+/g, ' ').trim()
    const parsed = parseDue(dueText, anchor)

    const stripPrefix = (s: string): string =>
      s
        .replace(/^【[^】]{1,24}】/, '')
        .replace(/^[@＠]\S+\s*/, '')
        .replace(/^(各位同学好|各位同学|同学们|大家好|请注意)[，,、\s]*/, '')
        .trim()

    const clauses = sentence.split(/[，,]/).map(stripPrefix).filter(Boolean)
    const timeClause = clauses.find((c) => {
      TIME_RE.lastIndex = 0
      return TIME_RE.test(c)
    })
    const actionClause = clauses.find((c) => actionRe.test(c))
    const core = timeClause || actionClause || clauses[0] || sentence

    let title = core
      .replace(new RegExp(TIME_SRC, 'g'), '')
      .replace(/^(请在|请于|请|需在|需要|需|并于|于|在)/, '')
      .replace(/^前(?=[把交提上完做发])/, '')
      .replace(/^前/, '')
      .replace(/(原定|定于|暂定)\s*$/, '')
      .replace(/[。；;：:、\s]+$/, '')
      .trim()

    if (title.length < 5) {
      title = (actionClause || core)
        .replace(new RegExp(TIME_SRC, 'g'), '')
        .replace(/^前(?=[把交提上完做发])/, '')
        .trim()
    }

    // 改期通知：原文往往不重复活动全名，用"课程 + 讲座（改期）"给出一个能认出来的任务名
    if (isReschedule) {
      const subject = plain
        .replace(/^[@＠]\S+\s*/, '')
        .replace(/原定[\s\S]*$/, '')
        .replace(/^【[^】]*】/, '')
        .replace(/课程$/, '')
        .trim()
      if (subject.length >= 2 && subject.length <= 18) {
        title = /讲座/.test(sentence) ? `${subject}讲座（改期）` : `${subject}（改期）`
      }
    }

    if (title.length > 42) title = title.slice(0, 42)
    if (!title) title = sentence.slice(0, 24)

    // "第三章作业：前把 P78 习题…"这类结构，冒号前才是任务名
    const colonCut = title.match(/^(.{3,22})[：:]\s*(?:前?把|请|需|要|将|按|于)/)
    if (colonCut) title = colonCut[1].trim()

    const kind = /考试|闭卷|开卷|补考/.test(sentence)
      ? '考试'
      : /实验|上机|Docker/i.test(sentence)
        ? '实验'
        : /讲座|报告会|活动|比赛|答辩/.test(sentence)
          ? '活动'
          : '作业'

    let location = ''
    const locParen = sentence.match(/地点[^（(]{0,8}[（(]([^）)]{2,20})[）)]/)
    const loc1 = sentence.match(/地点\s*[:：]?\s*(?:为|在)?\s*([^，。；\n（）()]{2,28})/)
    const loc2 = sentence.match(/(?:在|于)\s*([^，。；\n]{2,28}?)(?=上机|上课|考试|闭卷|开卷|举行|集合|签到|开会|进行|参加)/)
    if (locParen) {
      location = locParen[1].trim()
    } else if (loc1) {
      location = loc1[1].replace(/^(不变|待定)[，,]?/, '').trim()
    } else if (loc2) {
      location = loc2[1].trim()
    }

    const draft: ExtractedDraft = {
      title,
      course,
      kind,
      due_text: dueText,
      location,
      evidence: sentence.length > 80 ? sentence.slice(0, 80) : sentence
    }
    const scored = scoreConfidence(draft, parsed, text)
    items.push({
      ...draft,
      due_at: parsed.iso,
      precision: parsed.precision,
      confidence: scored.score,
      factors: scored.factors,
      ambiguous: parsed.ambiguous,
      reason: parsed.reason
    })
  }

  return {
    mode: 'demo',
    provider: '本地规则',
    model: 'rule-demo',
    latencyMs: Date.now() - t0,
    summary: items.length
      ? `从通知里找到 ${items.length} 个可执行任务（演示模式：本地规则抽取，未调用模型）`
      : '这条通知里没有找到明确的可执行任务（演示模式）',
    items
  }
}

async function callChat(messages: any[], baseUrl: string, model: string, key: string, timeoutMs = 45000): Promise<string> {
  const url = `${baseUrl.replace(/\/+$/, '')}/chat/completions`
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const body: any = { model, messages, temperature: 0.1, response_format: { type: 'json_object' } }
    let res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
      signal: controller.signal as any
    })
    if (res.status === 400) {
      // 部分兼容服务不支持 response_format，退一步再试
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

  if (settings.demoMode || !key) {
    return ruleExtract(rawText, anchor)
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
    return {
      ...draft,
      due_at: parsed.iso,
      precision: parsed.precision,
      confidence: scored.score,
      factors: scored.factors,
      ambiguous: parsed.ambiguous,
      reason: parsed.reason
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

  if (settings.demoMode || !key) {
    return { mode: 'demo', text: fallback() }
  }

  try {
    const content = await callChat(
      [
        {
          role: 'system',
          content: '你是大学生的时间管理助理。根据统计数据写 3 句话的本周总结，语气像一个靠谱的学长，不要用列表，不要夸张，总字数不超过 120 字。只输出正文。'
        },
        { role: 'user', content: JSON.stringify(stats) }
      ],
      settings.baseUrl,
      settings.model,
      key,
      30000
    )
    return { mode: 'live', text: stripFence(content).trim() }
  } catch (e: any) {
    return { mode: 'demo', text: `${fallback()}（模型调用失败，以上为本地统计：${e.message}）` }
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
      20000
    )
    return { ok: true, message: `连接成功：${content.slice(0, 20)}`, latencyMs: Date.now() - t0, model: settings.model }
  } catch (e: any) {
    return { ok: false, message: e.message || '连接失败', latencyMs: Date.now() - t0 }
  }
}

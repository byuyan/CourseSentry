import { extractNotice } from './ai'
import { normalize } from './logic'
import { parseDue } from './timeparse'

export interface EvalExpected {
  course: string
  titleKeywords: string[]
  dueKeywords: string[]
  date?: string
  items: number
  stepKeywords: string[]
}

export interface EvalCase {
  id: string
  label: string
  raw: string
  expected: EvalExpected
}

export interface EvalPrediction {
  items: number
  course: string
  title: string
  dueText: string
  dueDate: string | null
  steps: string[]
  effortMin: number
  nextAction: string
  evidence: string
}

export interface EvalScore {
  course: boolean
  title: boolean
  dueText: boolean
  dueDate: boolean | null
  itemCount: boolean
  steps: boolean
  overall: number
  stepsScore: number
}

export interface EvalCaseResult {
  id: string
  label: string
  raw: string
  expected: EvalExpected
  baseline: EvalPrediction
  ai: EvalPrediction | null
  baselineScore: EvalScore
  aiScore: EvalScore | null
  error?: string
}

export interface EvalMetrics {
  course: number
  title: number
  dueText: number
  dueDate: number
  itemCount: number
  overall: number
  steps: number
  nextAction: number
}

export interface EvalReport {
  mode: 'live'
  provider: string
  model: string
  latencyMs: number
  total: number
  cases: EvalCaseResult[]
  baseline: EvalMetrics
  ai: EvalMetrics
  delta: number
  wins: number
  losses: number
  ties: number
}

const ANCHOR = '2026-12-14T09:00:00'

/**
 * 20 条自编的课程通知，覆盖作业、实验、考试、讲座、改期/多任务等场景。
 * 这不是"模型训练集"，是固定评测集：规则基线和模型都跑同一批原文，输出同一组指标。
 */
export const EVAL_CASES: EvalCase[] = [
  {
    id: 'c01',
    label: '学习通调研报告',
    raw: '【数字经济概论】各位同学，本周五 23:59 前在学习通提交《平台经济调研报告》，PDF 格式，不少于 3000 字。',
    expected: { course: '数字经济概论', titleKeywords: ['平台经济调研报告'], dueKeywords: ['本周五', '23:59'], date: '2026-12-18', items: 1, stepKeywords: ['3000', 'PDF'] }
  },
  {
    id: 'c02',
    label: '概率论 P78 习题',
    raw: '【概率论与数理统计】下周一 18:00 前把 P78 习题 3.5—3.12 做在作业本上，周三课上交。',
    expected: { course: '概率论与数理统计', titleKeywords: ['P78'], dueKeywords: ['下周一', '18:00'], date: '2026-12-21', items: 1, stepKeywords: ['3.5', '3.8'] }
  },
  {
    id: 'c03',
    label: 'Docker 集群实验',
    raw: '【云计算技术】实验四 Docker 集群，本周四 20:00 前把实验报告交到实验楼 A302，超时扣分。',
    expected: { course: '云计算技术', titleKeywords: ['Docker', '实验'], dueKeywords: ['本周四', '20:00'], date: '2026-12-17', items: 1, stepKeywords: ['Docker', 'A302'] }
  },
  {
    id: 'c04',
    label: 'BP 神经网络实验',
    raw: '【人工智能基础】本周三 23:59 前提交 BP 神经网络实验代码和报告，打包成 zip 发到课程邮箱。',
    expected: { course: '人工智能基础', titleKeywords: ['BP', '神经网络'], dueKeywords: ['本周三', '23:59'], date: '2026-12-16', items: 1, stepKeywords: ['BP', 'zip'] }
  },
  {
    id: 'c05',
    label: '形势与政策心得',
    raw: '【形势与政策】下周二 23:59 前在学习通提交 800 字课堂心得，主题是数字经济与就业。',
    expected: { course: '形势与政策', titleKeywords: ['心得'], dueKeywords: ['下周二', '23:59'], date: '2026-12-22', items: 1, stepKeywords: ['800', '学习通'] }
  },
  {
    id: 'c06',
    label: 'CET-4 模拟卷',
    raw: '【大学英语】本周日 21:00 前完成 CET-4 模拟卷第二套，把答案拍照上传。',
    expected: { course: '大学英语', titleKeywords: ['CET-4', '模拟卷'], dueKeywords: ['本周日', '21:00'], date: '2026-12-20', items: 1, stepKeywords: ['CET-4', '拍照'] }
  },
  {
    id: 'c07',
    label: '网球理论作业',
    raw: '【网球】下周一 15:00 在体育馆交理论作业，写一段正手击球动作要点。',
    expected: { course: '网球', titleKeywords: ['理论作业'], dueKeywords: ['下周一', '15:00'], date: '2026-12-21', items: 1, stepKeywords: ['正手', '动作'] }
  },
  {
    id: 'c08',
    label: '微观经济学帕累托',
    raw: '【微观经济学】明天上课前把垄断与帕累托效率的习题做完，纸质版带到教室。',
    expected: { course: '微观经济学', titleKeywords: ['垄断', '帕累托'], dueKeywords: ['明天', '上课前'], items: 1, stepKeywords: ['垄断', '帕累托'] }
  },
  {
    id: 'c09',
    label: '线代第三章习题',
    raw: '【线性代数】周五课前交第三章习题，重点做 3.2 和 3.4 节。',
    expected: { course: '线性代数', titleKeywords: ['第三章'], dueKeywords: ['周五', '课前'], items: 1, stepKeywords: ['3.2', '3.4'] }
  },
  {
    id: 'c10',
    label: '马原小组展示',
    raw: '【马克思主义基本原理】下周三 10:00 小组展示 PPT，主题是剩余价值理论，提前 10 分钟到场。',
    expected: { course: '马克思主义基本原理', titleKeywords: ['PPT', '剩余价值'], dueKeywords: ['下周三', '10:00'], date: '2026-12-23', items: 1, stepKeywords: ['PPT', '剩余价值'] }
  },
  {
    id: 'c11',
    label: '数据结构链表实验',
    raw: '【数据结构】本周六 18:00 前在实验平台提交实验二链表实现，代码和实验报告一起交。',
    expected: { course: '数据结构', titleKeywords: ['链表'], dueKeywords: ['本周六', '18:00'], date: '2026-12-19', items: 1, stepKeywords: ['链表', '代码'] }
  },
  {
    id: 'c12',
    label: '操作系统调度实验',
    raw: '【操作系统】本周五 23:59 前提交进程调度实验报告，比较 FCFS 和 SJF 的平均等待时间。',
    expected: { course: '操作系统', titleKeywords: ['进程调度'], dueKeywords: ['本周五', '23:59'], date: '2026-12-18', items: 1, stepKeywords: ['FCFS', 'SJF'] }
  },
  {
    id: 'c13',
    label: 'Wireshark 抓包',
    raw: '【计算机网络】下周日 20:00 前交抓包分析作业，用 Wireshark 抓一次 HTTP 请求并截图。',
    expected: { course: '计算机网络', titleKeywords: ['抓包', 'Wireshark'], dueKeywords: ['下周日', '20:00'], date: '2026-12-27', items: 1, stepKeywords: ['Wireshark', 'HTTP'] }
  },
  {
    id: 'c14',
    label: '概率论期中考试',
    raw: '【概率论与数理统计】下周三 14:00 期中考试，地点教学楼 B203，带学生证。',
    expected: { course: '概率论与数理统计', titleKeywords: ['期中考试'], dueKeywords: ['下周三', '14:00'], date: '2026-12-23', items: 1, stepKeywords: ['学生证', 'B203'] }
  },
  {
    id: 'c15',
    label: '平台经济讲座',
    raw: '【数字经济概论】明天 16:00 在明理南 105 有平台经济专题讲座，提前十分钟签到。',
    expected: { course: '数字经济概论', titleKeywords: ['讲座', '签到'], dueKeywords: ['明天', '16:00'], date: '2026-12-15', items: 1, stepKeywords: ['签到', '明理南'] }
  },
  {
    id: 'c16',
    label: '英语 200 词作文',
    raw: '【大学英语】本周四 23:59 前在学习通提交 200 词英语作文，题目是 Digital Economy。',
    expected: { course: '大学英语', titleKeywords: ['作文', 'Digital Economy'], dueKeywords: ['本周四', '23:59'], date: '2026-12-17', items: 1, stepKeywords: ['200', 'Digital'] }
  },
  {
    id: 'c17',
    label: '操场体测',
    raw: '【体育】下周上午 9:00 在操场进行体测，带校园卡，提前吃早饭。',
    expected: { course: '体育', titleKeywords: ['体测'], dueKeywords: ['下周', '9:00'], items: 1, stepKeywords: ['校园卡', '早饭'] }
  },
  {
    id: 'c18',
    label: '云计算立项书',
    raw: '【云计算技术】两周后交课程项目立项书，写清选题、数据源和预期成果，截止日另行通知。',
    expected: { course: '云计算技术', titleKeywords: ['立项书'], dueKeywords: ['两周后'], items: 1, stepKeywords: ['选题', '数据源'] }
  },
  {
    id: 'c19',
    label: 'Transformer 阅读笔记',
    raw: '【人工智能基础】本周五 23:59 前提交论文阅读笔记，选一篇 Transformer 相关论文，写 500 字。',
    expected: { course: '人工智能基础', titleKeywords: ['论文', 'Transformer'], dueKeywords: ['本周五', '23:59'], date: '2026-12-18', items: 1, stepKeywords: ['500', 'Transformer'] }
  },
  {
    id: 'c20',
    label: '一条通知两件事',
    raw: '【数字经济概论】本周五 23:59 前交《平台经济调研报告》；下周一 14:00 在 B203 进行期末口试，提前准备 5 分钟陈述。',
    expected: { course: '数字经济概论', titleKeywords: ['平台经济调研报告', '口试'], dueKeywords: ['本周五', '23:59'], date: '2026-12-18', items: 2, stepKeywords: ['平台', '口试'] }
  }
]

function includesAll(text: string, keywords: string[]): boolean {
  const t = normalize(text)
  return keywords.every((k) => t.includes(normalize(k)))
}

function dedupeDate(value: string | null): string | null {
  if (!value) return null
  return value.slice(0, 10)
}

function emptyPrediction(): EvalPrediction {
  return { items: 0, course: '', title: '', dueText: '', dueDate: null, steps: [], effortMin: 0, nextAction: '', evidence: '' }
}

function baselineExtract(raw: string): EvalPrediction {
  const course = raw.match(/【(.+?)】/)?.[1]?.trim() || ''
  const cleaned = raw
    .replace(/【.*?】/g, '')
    .replace(/^\s*(?:各位同学|同学们|大家)[，,：:]?/, '')
    .trim()
  const first = cleaned.split(/\n/)[0] || cleaned
  const title = first.split(/[，。；;！？!?]/)[0].replace(/^(?:请|记得|注意)[，,：:]?/, '').slice(0, 28)
  const dueText = raw.match(/(?:本周|下周|这周|周[一二三四五六日天]|明天|今天|今晚|\d{1,2}月\d{1,2}日)[^，。；;\n]{0,18}/)?.[0] || ''
  const parsed = parseDue(dueText, new Date(ANCHOR))
  return {
    items: 1,
    course,
    title,
    dueText,
    dueDate: dedupeDate(parsed.iso),
    steps: [],
    effortMin: 0,
    nextAction: '',
    evidence: first.slice(0, 80)
  }
}

function score(prediction: EvalPrediction, expected: EvalExpected): EvalScore {
  const course = normalize(prediction.course) === normalize(expected.course)
  const title = includesAll(prediction.title, expected.titleKeywords)
  const dueText = includesAll(prediction.dueText, expected.dueKeywords)
  const dueDate = expected.date ? dedupeDate(prediction.dueDate) === expected.date : null
  const itemCount = prediction.items === expected.items
  const steps = prediction.steps.length >= 2 && includesAll(prediction.steps.join(' '), expected.stepKeywords)
  const fields = [
    course,
    title,
    dueText,
    itemCount,
    ...(dueDate === null ? [] : [dueDate])
  ]
  const overall = Number(((fields.filter(Boolean).length / fields.length) * 100).toFixed(1))
  return { course, title, dueText, dueDate, itemCount, steps, overall, stepsScore: steps ? 100 : 0 }
}

function aggregate(rows: EvalCaseResult[], side: 'baseline' | 'ai'): EvalMetrics {
  const total = rows.length
  const zero: EvalScore = {
    course: false, title: false, dueText: false, dueDate: null, itemCount: false,
    steps: false, overall: 0, stepsScore: 0
  }
  const pct = (n: number): number => Number(((n / total) * 100).toFixed(1))
  const scores = rows.map((r) => (side === 'baseline' ? r.baselineScore : r.aiScore) || zero)
  const field = (key: 'course' | 'title' | 'dueText' | 'itemCount'): number =>
    pct(scores.filter((s) => s[key]).length)
  const dateRows = rows.filter((r) => (side === 'baseline' ? r.baselineScore : r.aiScore || zero).dueDate !== null)
  const dateHits = dateRows.filter((r) => (side === 'baseline' ? r.baselineScore : r.aiScore)?.dueDate).length
  return {
    course: field('course'),
    title: field('title'),
    dueText: field('dueText'),
    dueDate: dateRows.length ? Number(((dateHits / dateRows.length) * 100).toFixed(1)) : 0,
    itemCount: field('itemCount'),
    overall: Number((scores.reduce((n, s) => n + s.overall, 0) / Math.max(1, total)).toFixed(1)),
    steps: pct(scores.filter((s) => s.stepsScore > 0).length),
    nextAction: pct(rows.filter((r) => (side === 'baseline' ? r.baseline : r.ai)?.nextAction).length)
  }
}

/**
 * 真实模型评测。20 条全部走一遍，失败的单条记录错误，不伪造通过。
 * 模型调用使用应用内已保存的 Key，Key 不落日志。
 * 模型接口有并发/频率限制，这里 2 条并发；遇到限流会等一会儿重试，避免 20 条里有十几条直接失败。
 */
export async function runRulesVsAiEval(): Promise<EvalReport> {
  const t0 = Date.now()
  let model = ''
  let provider = ''

  const rows = await mapLimit(EVAL_CASES, 2, async (c): Promise<EvalCaseResult> => {
    const baseline = baselineExtract(c.raw)
    let ai: EvalPrediction | null = null
    let error = ''
    try {
      const result = await evalExtractWithRetry(c.raw)
      provider = result.provider
      model = result.model
      const first = result.items[0]
      ai = {
        items: result.items.length,
        course: first?.course || '',
        title: (result.items || []).map((i) => i.title).join(' '),
        dueText: (result.items || []).map((i) => i.due_text).join(' '),
        dueDate: dedupeDate(first?.due_at || null),
        steps: (result.items || []).flatMap((i) => i.steps || []),
        effortMin: first?.effort_min || 0,
        nextAction: first?.next_action || '',
        evidence: (result.items || []).map((i) => i.evidence).join(' ')
      }
    } catch (e: any) {
      error = e?.message || String(e)
    }

    return {
      id: c.id,
      label: c.label,
      raw: c.raw,
      expected: c.expected,
      baseline,
      ai,
      baselineScore: score(baseline, c.expected),
      aiScore: ai ? score(ai, c.expected) : null,
      error: error || undefined
    }
  })

  const baseline = aggregate(rows, 'baseline')
  const ai = aggregate(rows, 'ai')
  const wins = rows.filter((r) => r.aiScore && r.aiScore.overall > r.baselineScore.overall).length
  const losses = rows.filter((r) => r.aiScore && r.aiScore.overall < r.baselineScore.overall).length
  const ties = rows.filter((r) => r.aiScore && r.aiScore.overall === r.baselineScore.overall).length

  return {
    mode: 'live',
    provider,
    model,
    latencyMs: Date.now() - t0,
    total: rows.length,
    cases: rows,
    baseline,
    ai,
    delta: Number((ai.overall - baseline.overall).toFixed(1)),
    wins,
    losses,
    ties
  }
}

async function evalExtractWithRetry(raw: string) {
  let lastError: any = null
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await extractNotice(raw, ANCHOR)
    } catch (e: any) {
      lastError = e
      const message = e?.message || String(e)
      if (!/请求过于频繁|429|rate limit/i.test(message) || attempt === 2) throw lastError
      // 让出限流窗口，再试一次；20 条评测不追求秒回，追求真实结果。
      await new Promise((resolve) => setTimeout(resolve, 20000 + attempt * 10000))
    }
  }
  throw lastError
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++
      results[index] = await fn(items[index])
    }
  })
  await Promise.all(workers)
  return results
}

export function emptyEvalPrediction(): EvalPrediction {
  return emptyPrediction()
}

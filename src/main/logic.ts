import { hasLooseTimeWord, Parsed } from './timeparse'

export interface ExtractedDraft {
  title: string
  course: string
  kind: string
  due_text: string
  location: string
  evidence: string
  note?: string
}

export type ConfidenceLevel = 'high' | 'medium' | 'low'

/** 规则打分，不用模型自评 —— 每条分数都能拆开解释 */
export function scoreConfidence(
  item: ExtractedDraft,
  parsed: Parsed,
  rawText: string
): { score: number; level: ConfidenceLevel; factors: string[] } {
  let score = 0
  const factors: string[] = []

  if (item.title && item.title.trim().length >= 4) { score += 0.3; factors.push('任务名完整 +0.30') }
  else factors.push('任务名不完整 +0.00')

  if (item.course) { score += 0.15; factors.push('识别到课程 +0.15') }

  if (parsed.precision === 'datetime') { score += 0.35; factors.push('截止时间精确到分钟 +0.35') }
  else if (parsed.precision === 'date') { score += 0.22; factors.push('只精确到日期 +0.22') }
  else factors.push('没有解析出时间 +0.00')

  if (item.location) { score += 0.1; factors.push('有地点 +0.10') }
  if (item.evidence) { score += 0.05; factors.push('有原文依据 +0.05') }

  if (parsed.ambiguous) { score -= 0.18; factors.push('时间表述有歧义 -0.18') }
  if (hasLooseTimeWord(rawText)) { score -= 0.15; factors.push('原文含"待定/另行通知" -0.15') }

  score = Math.max(0.05, Math.min(0.98, Number(score.toFixed(2))))
  const level: ConfidenceLevel = score >= 0.82 ? 'high' : score >= 0.6 ? 'medium' : 'low'
  return { score, level, factors }
}

/** 文本归一化：去掉空白、标点、表情，保留汉字数字字母 */
export function normalize(text: string): string {
  return (text || '')
    .replace(/[\s\u3000]/g, '')
    .replace(/[，。！？、；：""''（）《》【】…—\-·.,!?;:"'()<>\[\]]/g, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .toLowerCase()
}

function bigrams(s: string): Set<string> {
  const out = new Set<string>()
  for (let i = 0; i < s.length - 1; i++) out.add(s.slice(i, i + 2))
  return out
}

/** 字符二元组 Jaccard 相似度，确定性的、可解释的重复检测 */
export function similarity(a: string, b: string): number {
  const A = bigrams(normalize(a))
  const B = bigrams(normalize(b))
  if (A.size === 0 || B.size === 0) return 0
  let inter = 0
  for (const x of A) if (B.has(x)) inter++
  return inter / (A.size + B.size - inter)
}

export interface ExistingNotice {
  id: string
  title: string
  course: string
  raw_text: string
  due_at?: string | null
}

export interface RelationResult {
  duplicateOf: { id: string; title: string; similarity: number } | null
  updateOf: { id: string; title: string; oldDue: string | null; newDue: string | null; similarity: number } | null
}

/**
 * 判断这条新通知是"重复"还是"改期"。
 * 相似度由代码算；只有"标题高度相似但截止时间变了"才升级为改期候选，最终仍由人确认。
 */
export function detectRelation(
  incoming: { title: string; course: string; rawText: string; dueAt: string | null },
  existing: ExistingNotice[]
): RelationResult {
  let best: { n: ExistingNotice; sim: number; rawSim: number } | null = null
  for (const n of existing) {
    const rawSim = similarity(incoming.rawText, n.raw_text)
    const keySim = similarity(`${incoming.course}${incoming.title}`, `${n.course}${n.title}`)
    const sim = Math.max(rawSim, keySim)
    if (!best || sim > best.sim) best = { n, sim, rawSim }
  }
  if (!best) return { duplicateOf: null, updateOf: null }

  const titleClose = similarity(incoming.title, best.n.title) >= 0.55
  // 原文几乎一字不差，也足够说明是同一条通知被改过
  const textAlmostSame = best.rawSim >= 0.85
  const sameCourse = !!incoming.course && incoming.course === best.n.course
  const dueChanged = (incoming.dueAt || '') !== (best.n.due_at || '')

  if (best.sim >= 0.62 && sameCourse && dueChanged && (titleClose || textAlmostSame)) {
    return {
      duplicateOf: null,
      updateOf: {
        id: best.n.id,
        title: best.n.title,
        oldDue: best.n.due_at ?? null,
        newDue: incoming.dueAt,
        similarity: Number(best.sim.toFixed(2))
      }
    }
  }
  if (best.sim >= 0.7) {
    return {
      duplicateOf: { id: best.n.id, title: best.n.title, similarity: Number(best.sim.toFixed(2)) },
      updateOf: null
    }
  }
  return { duplicateOf: null, updateOf: null }
}

export interface ConflictTask {
  id: string
  title: string
  course: string
  due_at: string
  status: string
}

export interface ConflictPair {
  a: string
  b: string
  minutes: number
  label: string
}

const CONFLICT_WINDOW_MIN = 120

/** 时间冲突：同一时段（2 小时内）有两个未完成的截止项，由代码算，不由模型猜 */
export function computeConflicts(tasks: ConflictTask[]): { pairs: ConflictPair[]; ids: Set<string> } {
  const open = tasks.filter((t) => t.status !== 'done' && !!t.due_at)
  const pairs: ConflictPair[] = []
  const ids = new Set<string>()
  for (let i = 0; i < open.length; i++) {
    for (let j = i + 1; j < open.length; j++) {
      const a = open[i]
      const b = open[j]
      const ta = new Date(a.due_at).getTime()
      const tb = new Date(b.due_at).getTime()
      const diff = Math.abs(ta - tb) / 60000
      if (diff <= CONFLICT_WINDOW_MIN) {
        pairs.push({
          a: a.id,
          b: b.id,
          minutes: Math.round(diff),
          label: diff < 1 ? '截止时间几乎相同' : `相隔 ${Math.round(diff)} 分钟`
        })
        ids.add(a.id)
        ids.add(b.id)
      }
    }
  }
  return { pairs, ids }
}

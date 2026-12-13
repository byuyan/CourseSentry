/**
 * 中文课程通知里的时间短语解析。
 *
 * 设计原则（会在作品说明文档里作为"代码控制点"的证据）：
 * 模型只负责把原文里的时间短语原样抄出来，绝不负责"换算成几月几号几点"。
 * 换算全部由本文件的确定性代码完成，可测试、可解释、可复现。
 */
export type Precision = 'datetime' | 'date' | 'none'

export interface Parsed {
  iso: string | null // 本地时间 YYYY-MM-DDTHH:mm（不带时区，便于字符串比较排序）
  precision: Precision
  phrase: string
  ambiguous: boolean
  reason: string
}

const WEEK_MAP: Record<string, number> = {
  一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7,
  '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

export function fmt(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function startOfWeek(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  const shift = (x.getDay() + 6) % 7 // 周一为一周起点
  x.setDate(x.getDate() - shift)
  return x
}

export function parseDue(phraseIn: string, anchorIn: Date): Parsed {
  const phrase = (phraseIn || '').replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 65248))
  const empty: Parsed = { iso: null, precision: 'none', phrase: '', ambiguous: false, reason: '原文没有给出可识别的时间' }
  if (!phrase.trim()) return empty

  const anchor = new Date(anchorIn.getTime())
  let base: Date | null = null
  let ambiguous = false
  let reason = ''
  let m: RegExpMatchArray | null

  if ((m = phrase.match(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?/))) {
    base = new Date(+m[1], +m[2] - 1, +m[3])
  } else if ((m = phrase.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/))) {
    base = new Date(anchor.getFullYear(), +m[1] - 1, +m[2])
    if (base.getTime() < anchor.getTime() - 1000 * 60 * 60 * 24 * 180) {
      base.setFullYear(base.getFullYear() + 1)
    }
  } else if ((m = phrase.match(/(?:^|[^\d])(\d{1,2})\s*[\/\-]\s*(\d{1,2})(?![\d:：])/))) {
    base = new Date(anchor.getFullYear(), +m[1] - 1, +m[2])
    if (base.getTime() < anchor.getTime() - 1000 * 60 * 60 * 24 * 180) {
      base.setFullYear(base.getFullYear() + 1)
    }
  } else if (/大后天/.test(phrase)) {
    base = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + 3)
  } else if (/后天/.test(phrase)) {
    base = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + 2)
  } else if (/明天|明日/.test(phrase)) {
    base = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + 1)
  } else if (/今天|今日|今晚/.test(phrase)) {
    base = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate())
  } else if ((m = phrase.match(/(本|这|下下|下)?\s*(?:周|星期|礼拜)\s*([一二三四五六日天1-7])/))) {
    const prefix = m[1] || ''
    const weekday = WEEK_MAP[m[2]]
    const monday = startOfWeek(anchor)
    let weekOffset = 0
    if (prefix === '下下') weekOffset = 2
    else if (prefix === '下') weekOffset = 1
    else if (prefix === '本' || prefix === '这') weekOffset = 0

    const day = new Date(monday.getTime())
    day.setDate(monday.getDate() + weekOffset * 7 + (weekday - 1))

    if (!prefix) {
      // 只写"周三"没写哪一周：按"下一个周三"给出候选，但必须挂上"需确认"
      ambiguous = true
      reason = '原文只写了星期，没有写是哪一周，按下一个该星期给出候选'
      const today = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate())
      while (day.getTime() < today.getTime()) day.setDate(day.getDate() + 7)
    }
    base = day
  }

  let hh = -1
  let mm = 0
  let hasTime = false
  const periodMatch = phrase.match(/(上午|下午|晚上|傍晚|中午|凌晨|早上|晚|早)/)
  const period = periodMatch ? periodMatch[1] : ''

  if ((m = phrase.match(/(\d{1,2})\s*[:：]\s*(\d{2})/))) {
    hh = +m[1]; mm = +m[2]; hasTime = true
  } else if ((m = phrase.match(/(\d{1,2})\s*点\s*(半|(\d{1,2})\s*分?)?/))) {
    hh = +m[1]
    if (m[2] === '半') mm = 30
    else if (m[3]) mm = +m[3]
    hasTime = true
  } else if ((m = phrase.match(/(\d{1,2})\s*时\s*(半)?/))) {
    hh = +m[1]
    if (m[2] === '半') mm = 30
    hasTime = true
  }

  if (hasTime) {
    if (hh === 24) { hh = 23; mm = 59 }
    const evening = /下午|晚上|傍晚|晚/.test(period)
    const noon = /中午/.test(period)
    if (evening && hh < 12) hh += 12
    if (noon && hh < 11) hh += 12
    if (/凌晨/.test(period) && hh === 12) hh = 0
    if (hh > 23 || mm > 59) hasTime = false
  }

  if (base && hasTime) {
    base.setHours(hh, mm, 0, 0)
    return { iso: fmt(base), precision: 'datetime', phrase: phrase.trim(), ambiguous, reason }
  }
  if (base) {
    base.setHours(23, 59, 0, 0)
    return {
      iso: fmt(base), precision: 'date', phrase: phrase.trim(), ambiguous,
      reason: reason || '原文只给到日期，按当天 23:59 作为截止时间'
    }
  }
  if (hasTime) {
    const today = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate(), hh, mm)
    return {
      iso: fmt(today), precision: 'datetime', phrase: phrase.trim(), ambiguous: true,
      reason: '原文只有时间没有日期，按今天给出候选'
    }
  }
  return { ...empty, phrase: phrase.trim(), reason: '这句话里没有能确定到日期的时间信息' }
}

/** 原文里出现这些词，说明时间本身是可变的，必须人工确认 */
export function hasLooseTimeWord(text: string): boolean {
  return /待定|另行通知|暂定|未定|TBD|tbd|择期|后续通知|等通知/.test(text)
}

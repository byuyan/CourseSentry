const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

export function parseLocal(iso: string): Date | null {
  if (!iso) return null
  // 带时区的时间（如账户时间、文件时间）交给 Date 转成本地时区；
  // 不带时区的数据库时间按“本来就是本地时间”解析，避免整体偏移 8 小时。
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(iso)) {
    const d = new Date(iso)
    return isNaN(d.getTime()) ? null : d
  }
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/)
  if (!m) {
    const d = new Date(iso)
    return isNaN(d.getTime()) ? null : d
  }
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])
}

export function fmtDate(iso: string | null, withTime = true): string {
  const d = parseLocal(iso || '')
  if (!d) return '未设置时间'
  const now = new Date()
  const sameYear = d.getFullYear() === now.getFullYear()
  const head = sameYear
    ? `${d.getMonth() + 1}月${d.getDate()}日`
    : `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  return withTime ? `${head} ${WEEKDAYS[d.getDay()]} ${time}` : `${head} ${WEEKDAYS[d.getDay()]}`
}

export function fmtShort(iso: string | null): string {
  const d = parseLocal(iso || '')
  if (!d) return '—'
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function relativeDue(iso: string | null): { text: string; tone: 'normal' | 'warn' | 'danger' | 'muted' } {
  const d = parseLocal(iso || '')
  if (!d) return { text: '没有截止时间', tone: 'muted' }
  const diff = d.getTime() - Date.now()
  const abs = Math.abs(diff)
  const day = 24 * 3600 * 1000

  if (diff < 0) {
    if (abs < 3600 * 1000) return { text: '刚刚过期', tone: 'danger' }
    if (abs < day) return { text: `已逾期 ${Math.round(abs / 3600000)} 小时`, tone: 'danger' }
    return { text: `已逾期 ${Math.round(abs / day)} 天`, tone: 'danger' }
  }
  if (diff < 3600 * 1000) return { text: `还有 ${Math.max(1, Math.round(diff / 60000))} 分钟`, tone: 'danger' }
  if (diff < day) return { text: `还有 ${Math.round(diff / 3600000)} 小时`, tone: 'warn' }
  if (diff < 2 * day) return { text: '明天截止', tone: 'warn' }
  if (diff < 7 * day) return { text: `还有 ${Math.round(diff / day)} 天`, tone: 'normal' }
  return { text: `还有 ${Math.round(diff / day)} 天`, tone: 'muted' }
}

export function todayLabel(): string {
  const d = new Date()
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日 ${WEEKDAYS[d.getDay()]}`
}

export function greeting(): string {
  const h = new Date().getHours()
  if (h < 6) return '还没睡'
  if (h < 11) return '早上好'
  if (h < 14) return '中午好'
  if (h < 18) return '下午好'
  return '晚上好'
}

/** 隐私遮罩：把手机号、学号这类长数字打码，截图和录屏时用 */
export function maskSensitive(text: string, enabled: boolean): string {
  if (!enabled || !text) return text
  return text
    .replace(/\b1[3-9]\d{9}\b/g, (m) => `${m.slice(0, 3)}****${m.slice(7)}`)
    .replace(/\b\d{10,12}\b/g, (m) => `${m.slice(0, 4)}****${m.slice(-2)}`)
}

export function copyText(text: string): Promise<void> {
  return navigator.clipboard.writeText(text)
}

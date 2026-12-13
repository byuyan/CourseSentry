const fs = require('fs')
const path = require('path')
const p = path.join(process.cwd(), 'src/main/db.ts')
let s = fs.readFileSync(p, 'utf8')

const reps = [
  [`postedAt: d(-2, 10, 12),`, `postedAt: d(-4, 10, 12),`],
  [
    `rawText: '【数字经济概论】各位同学好，本周五 23:59 前提交《平台经济调研报告》，字数不少于 3000 字，提交至学习通作业区。迟交按 80% 计分，请勿压缩包命名错误。',`,
    `rawText: '【数字经济概论】各位同学好，下周五 23:59 前提交《平台经济调研报告》，字数不少于 3000 字，提交至学习通作业区。迟交按 80% 计分。',`
  ],
  [
    `due_text: '本周五 23:59', due_at: d(4, 23, 59), precision: 'datetime',`,
    `due_text: '下周五 23:59', due_at: d(5, 23, 59), precision: 'datetime',`
  ],
  [`location: '学习通作业区', evidence: '本周五 23:59 前提交《平台经济调研报告》',`, `location: '学习通作业区', evidence: '下周五 23:59 前提交《平台经济调研报告》',`],
  [
    `rawText: '【云计算技术】实验四安排：下周三下午 3:00 在鉴湖校区实验楼 A-302 上机，实验报告需在实验结束后三天内提交，即 6 月 21 日 18:00 前。请提前安装 Docker。',`,
    `rawText: '【云计算技术】实验四安排：明天下午 3:00 在鉴湖校区实验楼 A-302 上机，实验报告需在实验结束后三天内提交。请提前安装 Docker。',`
  ],
  [
    `due_text: '下周三下午 3:00', due_at: d(4, 15, 0), precision: 'datetime',`,
    `due_text: '明天下午 3:00', due_at: d(1, 15, 0), precision: 'datetime',`
  ],
  [
    `location: '鉴湖校区实验楼 A-302', evidence: '下周三下午 3:00 在鉴湖校区实验楼 A-302 上机',`,
    `location: '鉴湖校区实验楼 A-302', evidence: '明天下午 3:00 在鉴湖校区实验楼 A-302 上机',`
  ],
  [
    `rawText: '【形势与政策】期末考试安排：第 16 周周三上午 9:00-11:00 在教四 301 闭卷考试，考试范围为本学期全部专题，请携带学生证。',`,
    `rawText: '【形势与政策】期末考试安排：下下周三上午 9:00-11:00 在教四 301 闭卷考试，考试范围为本学期全部专题，请携带学生证。',`
  ],
  [`due_text: '第 16 周周三上午 9:00', due_at: d(9, 9, 0), precision: 'datetime',`, `due_text: '下下周三上午 9:00', due_at: d(10, 9, 0), precision: 'datetime',`],
  [`location: '教四 301', evidence: '第 16 周周三上午 9:00-11:00 在教四 301 闭卷考试',`, `location: '教四 301', evidence: '下下周三上午 9:00-11:00 在教四 301 闭卷考试',`],
  [
    `rawText: '@全体成员 数字经济概论课程原定 6 月 19 日晚 19:00 的讲座因故调整，改到 6 月 20 日下午 2:30，地点不变（图书馆报告厅）。',`,
    `rawText: '@全体成员 数字经济概论课程原定今晚 19:00 的讲座因故调整，改到明天下午 4:00，地点不变（图书馆报告厅）。',`
  ],
  [`due_text: '6 月 20 日下午 2:30', due_at: d(6, 14, 30), precision: 'datetime',`, `due_text: '明天下午 4:00', due_at: d(1, 16, 0), precision: 'datetime',`],
  [
    `location: '图书馆报告厅', evidence: '改到 6 月 20 日下午 2:30，地点不变（图书馆报告厅）',`,
    `location: '图书馆报告厅', evidence: '改到明天下午 4:00，地点不变（图书馆报告厅）',`
  ],
  [`this.replaceNoticeText(n4.id, n4.raw_text, '改期：6 月 19 日 19:00 → 6 月 20 日 14:30')`, `this.replaceNoticeText(n4.id, n4.raw_text, '改期：今晚 19:00 → 明天 16:00')`],
  [
    `rawText: '【人工智能基础】小组作业：请各小组在 6 月 18 日 21:30 前提交 BP 神经网络实验代码与报告压缩包，命名格式为"组号-课程名"。每组 4-5 人，代码需可复现。',`,
    `rawText: '【人工智能基础】小组作业：请各小组在今晚 21:30 前提交 BP 神经网络实验代码与报告压缩包，命名格式为"组号-课程名"。每组 4-5 人。',`
  ],
  [`due_text: '6 月 18 日 21:30', due_at: d(4, 21, 30), precision: 'datetime',`, `due_text: '今晚 21:30', due_at: d(0, 21, 30), precision: 'datetime',`],
  [
    `evidence: '在 6 月 18 日 21:30 前提交 BP 神经网络实验代码与报告压缩包',`,
    `evidence: '在今晚 21:30 前提交 BP 神经网络实验代码与报告压缩包',`
  ]
]

let missing = 0
for (const [from, to] of reps) {
  const idx = s.indexOf(from)
  if (idx < 0) {
    console.log('MISS: ' + from.slice(0, 48).replace(/\n/g, ' '))
    missing++
    continue
  }
  s = s.slice(0, idx) + to + s.slice(idx + from.length)
}

const tailStart = s.indexOf('    // 一条已完成的历史任务')
if (tailStart < 0) {
  console.log('MISS: tail start')
  missing++
} else {
  const tailEnd = s.indexOf('    this.persistNow()', tailStart)
  const newTail = `    // 一条已完成的历史任务，让周报和完成率有数据
    const n6 = this.createNotice({
      sourceId: mk('text', '示例-英语四级报名.txt').id,
      course: '大学英语',
      title: '四级报名缴费凭证',
      rawText: '【大学英语】四级报名表已统一提交，缴费凭证请在今晚前发到学委邮箱，逾期视为放弃本次报名。',
      postedAt: d(-6, 10, 0),
      isDemo: true
    })
    this.createItems(n6.id, 'demo', [{
      title: '核对四级报名缴费凭证', course: '大学英语', kind: '作业',
      due_text: '今晚前', due_at: d(-3, 18, 0), precision: 'date',
      location: '学委邮箱', evidence: '缴费凭证请在今晚前发到学委邮箱',
      confidence: 0.72, factors: ['任务名完整 +0.30', '识别到课程 +0.15', '只精确到日期 +0.22', '有原文依据 +0.05']
    }])
    this.confirmNotice(n6.id, this.all<ItemRow>(\`SELECT id FROM extracted_items WHERE notice_id = ?\`, [n6.id]).map((x) => x.id), 'new')
    this.exec(\`UPDATE tasks SET status = 'done', done_at = ?, is_demo = 1 WHERE notice_id = ?\`, [d(-3, 17, 20), n6.id])

    // 让创建时间跟随通知时间，周节奏图才有层次，而不是全挤在今天
    this.exec(\`UPDATE tasks SET created_at = COALESCE((SELECT posted_at FROM notices WHERE notices.id = tasks.notice_id), created_at), is_demo = 1\`)
`
  s = s.slice(0, tailStart) + newTail + s.slice(tailEnd)
}

fs.writeFileSync(p, s, 'utf8')
console.log(missing === 0 ? 'ALL REPLACEMENTS OK' : `DONE WITH ${missing} MISSES`)

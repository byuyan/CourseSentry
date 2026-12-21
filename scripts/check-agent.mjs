/**
 * v1.3.0 一句话指挥（Agent）mock 端到端验收脚本
 *
 * 本地起一个 OpenAI 兼容的 mock 服务，按当前对话已返回的工具结果决定下一步：
 *   1. 只读多步：查询任务 → 收尾（自动执行，不需要确认）
 *   2. 只读多轮：本周统计 → 查冲突 → 收尾
 *   3. 写操作确认：查任务 → 调 update_task_due → 停在确认卡 → 点“确认执行” → 收尾，任务截止真的改了
 *   4. 新建任务确认：create_task → 确认 → 任务表多一条
 *   5. 拒绝确认：update_task_due → 点“不执行” → 任务截止没变，模型收到 denied
 *   6. 离开首页再回来：未点的确认卡从主进程恢复（agentState）
 *   7. 工具参数校验失败：complete_task 传不存在的 id → 不弹确认卡，错误回给模型，模型解释
 *   8. 模型 429：优雅报错，保留执行轨迹
 *   9. 死循环保护：模型一直调工具，最多 MAX_ROUNDS=8 轮停下
 *  10. ai_runs 记录 mode=agent / prompt_version=cs-agent-v1.0，审计日志有 ai_agent 与 agent_write
 */
import { _electron as electron } from 'playwright-core'
import http from 'node:http'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'

const root = process.cwd()
const shots = path.join(root, 'shots')
fs.mkdirSync(shots, { recursive: true })

let calls = 0
let firstRequest = null
const callLog = []

function pad(n) {
  return n < 10 ? `0${n}` : String(n)
}
function isoAt(d, hh, mm) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(hh)}:${pad(mm)}`
}

let uid = 0
let retryHit = 0
function toolCall(name, args) {
  uid++
  return {
    id: `call_mock_${uid}`,
    type: 'function',
    function: { name, arguments: JSON.stringify(args) }
  }
}

function decide(payload) {
  const msgs = payload.messages || []
  const userMsg = msgs.find((m) => m.role === 'user')
  const ins = String(userMsg?.content || '').replace(/^用户指令：/, '')
  const toolMsgs = msgs.filter((m) => m.role === 'tool')
  const n = toolMsgs.length
  let lastTool = null
  if (n) {
    try {
      lastTool = JSON.parse(toolMsgs[n - 1].content)
    } catch {
      lastTool = null
    }
  }

  // 8. 限流
  if (ins.includes('测试限流')) {
    return { status: 429, body: { error: { message: 'mock 故意返回 429：rate limit exceeded' } } }
  }

  // 8b. 首次 429、重试后成功（验证自动退避重试一次）
  if (ins.includes('测试重试成功')) {
    if (retryHit === 0) {
      retryHit++
      return { status: 429, body: { error: { message: 'mock 第一次故意 429' } } }
    }
    if (n === 0) return { toolCalls: [toolCall('list_tasks', { status: 'open', within_hours: 24, limit: 3 })] }
    const tasks = lastTool?.tasks || []
    const text = tasks.length ? `重试一次后成功：${tasks.map((t) => `《${t.title}》`).join('、')}。` : '重试一次后成功：接下来 24 小时没有要交的任务。'
    return { content: text }
  }

  // 9. 死循环：一直调用只读工具
  if (ins.includes('测试死循环')) {
    return { toolCalls: [toolCall('list_tasks', { status: 'open', limit: 1 })] }
  }

  // 1. 今天最急的三件事
  if (ins.includes('今天最急的三件事')) {
    if (n === 0) return { toolCalls: [toolCall('list_tasks', { status: 'open', within_hours: 24, limit: 3 })] }
    const tasks = lastTool?.tasks || []
    const text = tasks.length
      ? `今天最急的三件事：${tasks.map((t, i) => `${i + 1}. 《${t.title}》（${t.course || '未标课程'}，截止 ${t.due}）`).join('；')}。按截止时间从早到晚，先啃第一项。`
      : '接下来 24 小时没有要交的任务，可以先做本周的其他作业。'
    return { content: text }
  }

  // 2. 这周逾期或冲突
  if (ins.includes('逾期或冲突')) {
    if (n === 0) return { toolCalls: [toolCall('week_stats', {})] }
    if (n === 1) return { toolCalls: [toolCall('find_conflicts', {})] }
    const stats = JSON.parse(toolMsgs[0].content)
    const conflicts = lastTool?.pairs || []
    const cText = conflicts.length
      ? `有 ${conflicts.length} 组时间冲突：${conflicts.map((p) => `《${p.a.title}》和《${p.b.title}》${p.label}`).join('；')}。`
      : '目前没有时间冲突。'
    return { content: `本周逾期 ${stats.overdue ?? 0} 项，${cText}建议先把撞车的一组错开。` }
  }

  // 3 / 5 / 6. 改截止时间
  const m = ins.match(/把任务「(.+?)」的截止时间改到(.+?)[。！!]?$/)
  if (m) {
    const title = m[1]
    const phrase = m[2].trim()
    if (n === 0) return { toolCalls: [toolCall('list_tasks', { status: 'open', keyword: title })] }
    if (n === 1) {
      const tasks = lastTool?.tasks || []
      const t = tasks.find((x) => x.title === title) || tasks[0]
      if (!t) return { content: `没有找到《${title}》这项任务，请核对一下任务名。` }
      return { toolCalls: [toolCall('update_task_due', { task_id: t.id, due_text: phrase, reason: '按用户的指令调整' })] }
    }
    if (lastTool?.denied) return { content: `好的，已取消，没有改动《${title}》的截止时间。` }
    if (lastTool?.ok) {
      const tail = lastTool.conflict ? `注意：${lastTool.conflict}。` : ''
      return { content: `已把《${title}》的截止时间改到${phrase}。${tail}` }
    }
    return { content: `没改成：《${title}》${lastTool?.error || '操作失败'}。` }
  }

  // 4. 新建任务
  if (ins.includes('帮我建一个任务')) {
    const after = ins.replace(/^.*?建一个任务[：:]\s*/, '')
    const parts = after.split(/[，,]/)
    const rawTitle = (parts[0] || '新任务').trim()
    const rest = parts.slice(1).join('，')
    const dm = rest.match(/(本周[一二三四五六日天]|下周[一二三四五六日天]|明天|今天|后天|大后天|\d{1,2}月\d{1,2}日)?\s*(?:上午|下午|晚上|中午)?\s*\d{1,2}[:：]\d{2}/)
    const dueText = dm ? dm[0].trim() : ''
    const title = `完成${rawTitle}`
    if (n === 0) {
      return {
        toolCalls: [
          toolCall('create_task', {
            title,
            course: rawTitle.includes('概率论') ? '概率论' : '',
            due_text: dueText,
            kind: '作业',
            effort_min: 40,
            next_action: '翻到 P78 先做前两题'
          })
        ]
      }
    }
    if (lastTool?.denied) return { content: '好的，已取消，没有新建任务。' }
    if (lastTool?.ok) return { content: `已新建任务《${title}》，截止${dueText}。` }
    return { content: `没建成：${lastTool?.error || '操作失败'}。` }
  }

  // 7. 完成任务（不存在的 id → 校验失败不弹确认卡）
  if (ins.includes('标成完成')) {
    if (n === 0) return { toolCalls: [toolCall('complete_task', { task_id: 'task_not_exist' })] }
    if (lastTool?.ok) return { content: `已把《${lastTool.title || '任务'}》标为已完成。` }
    return { content: `没找到这项任务：${lastTool?.error || '操作失败'}。请告诉我准确的任务名。` }
  }

  return { content: '我只能帮你管理课讯哨兵里的课程任务，比如查今天最急的事、改截止时间或新建任务。' }
}

const server = http.createServer((req, res) => {
  let body = ''
  req.on('data', (chunk) => (body += chunk))
  req.on('end', () => {
    calls++
    let payload = {}
    try {
      payload = JSON.parse(body)
    } catch {}
    if (!firstRequest) {
      firstRequest = {
        hasTools: Array.isArray(payload.tools),
        toolNames: (payload.tools || []).map((t) => t.function?.name),
        toolChoice: payload.tool_choice,
        temperature: payload.temperature,
        systemHasConfirmRule: String(payload.messages?.[0]?.content || '').includes('确认卡'),
        systemHasNow: String(payload.messages?.[0]?.content || '').includes('现在是')
      }
    }
    const userIns = String(payload.messages?.find((m) => m.role === 'user')?.content || '').slice(0, 40)
    const out = decide(payload)
    if (out.status) {
      callLog.push({ calls, userIns, http: out.status })
      res.writeHead(out.status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(out.body))
      return
    }
    if (out.toolCalls) {
      callLog.push({ calls, userIns, reply: 'tool_calls', tools: out.toolCalls.map((t) => `${t.function.name}(${t.function.arguments})`) })
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          choices: [{ message: { role: 'assistant', content: null, tool_calls: out.toolCalls } }]
        })
      )
      return
    }
    callLog.push({ calls, userIns, reply: 'content', text: out.content.slice(0, 60) })
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: out.content } }] }))
  })
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const port = server.address().port

const INSTALLED = process.env.CS_INSTALLED === '1'
const dataDir = path.join(os.tmpdir(), INSTALLED ? 'coursesentry-agent-check-installed' : 'coursesentry-agent-check')
fs.rmSync(dataDir, { recursive: true, force: true })
fs.mkdirSync(dataDir, { recursive: true })
fs.writeFileSync(
  path.join(dataDir, 'settings.json'),
  JSON.stringify(
    {
      baseUrl: `http://127.0.0.1:${port}/v1`,
      model: 'mock-agent',
      apiKey: 'plain:test-key',
      demoMode: false,
      privacyMask: false,
      remindEnabled: false,
      promptVersion: 'cs-extract-v2.0'
    },
    null,
    2
  )
)

const app = await electron.launch(
  INSTALLED
    ? { executablePath: 'D:\\2tool\\coursesentry\\课讯哨兵.exe', env: { ...process.env, CS_DATA_DIR: dataDir, CS_SEED: '1' } }
    : { args: ['.'], cwd: root, env: { ...process.env, CS_DATA_DIR: dataDir, CS_SEED: '1' } }
)
const page = await app.firstWindow()
const errors = []
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
page.on('console', (m) => {
  if (m.type() === 'error') errors.push('console: ' + m.text())
})

await page.waitForSelector('.lp-form', { timeout: 20000 })
const inputs = page.locator('.lp-input input')
await inputs.nth(0).fill('宇彬')
await inputs.nth(1).fill('coursesentry')
await inputs.nth(2).fill('coursesentry')
await page.locator('.lp-submit').click()
await page.waitForSelector('.titlebar', { timeout: 20000 })
await page.waitForSelector('.agent-card', { timeout: 20000 })
await page.waitForTimeout(900)

const results = {}
const shotCard = async (name) => {
  await page.locator('.agent-card').screenshot({ path: path.join(shots, name) })
}
const waitToastGone = async () => {
  await page.waitForFunction(() => !document.querySelector('.toast'), null, { timeout: 8000 }).catch(() => undefined)
  await page.waitForTimeout(120)
}

// 读取当前 result 的文字快照（通过 DOM）
const readSnapshot = async () => {
  return page.evaluate(() => {
    const card = document.querySelector('.agent-card')
    if (!card) return null
    const txt = (sel) => (card.querySelector(sel)?.textContent || '').replace(/\s+/g, ' ').trim()
    return {
      traceInput: txt('.agent-trace-input'),
      statusBadges: Array.from(card.querySelectorAll('.agent-trace-meta .badge')).map((b) => b.textContent.trim()),
      steps: Array.from(card.querySelectorAll('.agent-step')).map((li) => ({
        cls: li.className,
        title: (li.querySelector('.agent-step-title')?.textContent || '').trim(),
        args: (li.querySelector('.agent-step-args')?.textContent || '').trim(),
        result: (li.querySelector('.agent-step-result')?.textContent || '').trim(),
        badges: Array.from(li.querySelectorAll('.badge')).map((b) => b.textContent.trim())
      })),
      pending: card.querySelector('.agent-confirm')
        ? {
            title: txt('.agent-confirm-title'),
            desc: txt('.agent-confirm-desc'),
            changes: Array.from(card.querySelectorAll('.agent-change')).map((c) => c.textContent.replace(/\s+/g, ' ').trim()),
            note: txt('.agent-confirm-note'),
            danger: !!card.querySelector('.agent-confirm.is-danger')
          }
        : null,
      answer: txt('.agent-answer-text'),
      errors: Array.from(card.querySelectorAll('.agent-error')).map((e) => e.textContent.replace(/\s+/g, ' ').trim()),
      meta: txt('.agent-meta')
    }
  })
}

const waitSettled = async () => {
  await page.waitForFunction(() => !document.querySelector('.agent-card .spinner'), null, { timeout: 30000 })
  await page.waitForTimeout(120)
}

const runIns = async (text) => {
  await page.locator('.agent-input').fill(text)
  await page.locator('.agent-run-btn').click()
  await page.waitForFunction((t) => (document.querySelector('.agent-trace-input')?.textContent || '').includes(t), text.slice(0, 26), { timeout: 30000 })
  await waitSettled()
  return readSnapshot()
}

const tasksNow = async () => page.evaluate(async () => (await window.api.tasks.list()).tasks)

// 0) 初始卡片
results.initial = await readSnapshot()
await page.locator('.agent-card').screenshot({ path: path.join(shots, 'v15-00-agent-home.png') })

// 1) 只读：今天最急的三件事
await page.locator('.agent-suggest').filter({ hasText: '今天最急的三件事' }).click()
await page.waitForFunction(() => !!document.querySelector('.agent-answer-text'), null, { timeout: 30000 })
await waitSettled()
results.readToday = await readSnapshot()
await shotCard('v15-01-agent-read.png')

// 2) 只读多轮：这周有哪些逾期或冲突
await page.locator('.agent-suggest').filter({ hasText: '逾期或冲突' }).click()
await page.waitForFunction(() => (document.querySelector('.agent-answer-text')?.textContent || '').includes('冲突'), null, { timeout: 30000 })
await waitSettled()
results.readStats = await readSnapshot()

// 3) 改截止：点动态建议 → 停在确认卡 → 确认执行
const reschedSuggest = page.locator('.agent-suggest').filter({ hasText: '改到明天 12 点' }).first()
const reschedLabel = await reschedSuggest.innerText()
await reschedSuggest.click()
await page.waitForSelector('.agent-confirm', { timeout: 30000 })
await waitSettled()
results.reschedPending = await readSnapshot()
await shotCard('v15-02-agent-confirm-reschedule.png')

await page.locator('.agent-confirm-ok').click()
await page.waitForFunction(() => !document.querySelector('.agent-confirm') && !!document.querySelector('.agent-answer-text'), null, { timeout: 30000 })
await waitSettled()
results.reschedDone = await readSnapshot()
await waitToastGone()
await shotCard('v15-04-agent-done.png')

const now = new Date()
const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
const expectedResched = isoAt(tomorrow, 12, 0)
const tasksAfterResched = await tasksNow()
const rescheduledTask = tasksAfterResched.find((t) => t.due_at === expectedResched)
results.dbAfterResched = {
  expectedResched,
  found: !!rescheduledTask,
  title: rescheduledTask?.title || '',
  due_text: rescheduledTask?.due_text || '',
  conflict: rescheduledTask?.conflict_label || ''
}

// 4) 新建任务：确认 → 任务表多一条
const createIns = '帮我建一个任务：概率论 P78 习题，本周五 23:59 截止'
results.createPending = await runIns(createIns)
await waitToastGone()
await shotCard('v15-03-agent-confirm-create.png')
await page.locator('.agent-confirm-ok').click()
await page.waitForFunction(() => !document.querySelector('.agent-confirm') && !!document.querySelector('.agent-answer-text'), null, { timeout: 30000 })
await waitSettled()
results.createDone = await readSnapshot()
const friday = (() => {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const shift = (d.getDay() + 6) % 7
  d.setDate(d.getDate() - shift + 4)
  return isoAt(d, 23, 59)
})()
const tasksAfterCreate = await tasksNow()
const createdTask = tasksAfterCreate.find((t) => t.title === '完成概率论 P78 习题')
results.dbAfterCreate = {
  expectedDue: friday,
  found: !!createdTask,
  due_at: createdTask?.due_at || '',
  course: createdTask?.course || '',
  next_action: createdTask?.ai_next_action || '',
  effort_min: createdTask?.ai_effort_min || 0
}

// 5) 拒绝确认：点“不执行”，任务截止不变
const denyIns = '把任务「平台经济专题讲座」的截止时间改到明天 12 点'
const beforeDeny = (await tasksNow()).find((t) => t.title === '平台经济专题讲座')?.due_at
results.denyPending = await runIns(denyIns)
await page.locator('.agent-confirm-deny').click()
await page.waitForFunction(() => !document.querySelector('.agent-confirm') && !!document.querySelector('.agent-answer-text'), null, { timeout: 30000 })
await waitSettled()
results.denyDone = await readSnapshot()
await waitToastGone()
await shotCard('v15-05-agent-deny.png')
const afterDeny = (await tasksNow()).find((t) => t.title === '平台经济专题讲座')?.due_at
results.dbAfterDeny = { before: beforeDeny, after: afterDeny, unchanged: beforeDeny === afterDeny }

// 6) 离开首页再回来：确认卡从主进程恢复，再点确认
const restoreIns = '把任务「平台经济专题讲座」的截止时间改到明天 13 点'
results.restorePending = await runIns(restoreIns)
await page.locator('.nav-item').filter({ hasText: '任务板' }).click()
await page.waitForSelector('.page[data-page], .tasks-page, .titlebar', { timeout: 15000 }).catch(() => undefined)
await page.waitForTimeout(500)
await page.locator('.nav-item').filter({ hasText: '战情总览' }).click()
await page.waitForSelector('.agent-card', { timeout: 20000 })
await page.waitForTimeout(400)
results.restoredCard = await readSnapshot()
await page.locator('.agent-confirm-ok').click()
await page.waitForFunction(() => !document.querySelector('.agent-confirm') && !!document.querySelector('.agent-answer-text'), null, { timeout: 30000 })
await waitSettled()
results.restoreDone = await readSnapshot()
const expected13 = isoAt(tomorrow, 13, 0)
const lecture = (await tasksNow()).find((t) => t.title === '平台经济专题讲座')
results.dbAfterRestore = { expected: expected13, due_at: lecture?.due_at || '', matched: lecture?.due_at === expected13 }

// 7) 工具校验失败：不存在的 id，不弹确认卡，错误回给模型
results.notFound = await runIns('把「不存在的作业」标成完成')

// 8) 模型 429：自动重试 1 次后仍失败 → 优雅报错
results.rateLimited = await runIns('测试限流')
await shotCard('v15-06-agent-error.png')

// 8b) 模型首次 429、自动退避重试后成功
results.retryOnce = await runIns('测试重试成功')

// 9) 死循环保护：最多 8 轮
results.maxSteps = await runIns('测试死循环')
await waitToastGone()
await page.locator('.agent-error').last().scrollIntoViewIfNeeded()
await page.waitForTimeout(250)
await page.screenshot({ path: path.join(shots, 'v15-07-agent-maxsteps.png') })

// 10) 后台记录：ai_runs mode=agent + 审计日志
await page.locator('.nav-item').filter({ hasText: '后台管理' }).click()
await page.waitForSelector('.admin-page', { timeout: 20000 })
await page.waitForTimeout(600)
await page.locator('.admin-tab').filter({ hasText: 'AI 运行' }).click()
await page.waitForSelector('.admin-table', { timeout: 15000 })
await page.waitForTimeout(300)
await page.locator('.admin-chip').filter({ hasText: '智能体' }).click()
await page.waitForTimeout(400)
await page.locator('.admin-toolbar').scrollIntoViewIfNeeded()
await page.waitForTimeout(250)
await page.screenshot({ path: path.join(shots, 'v15-08-agent-admin-runs.png') })
results.adminRuns = await page.evaluate(async () => {
  const snap = await window.api.admin.snapshot()
  const runs = (snap.runs || []).filter((r) => r.mode === 'agent')
  const audits = snap.audit || []
  return {
    agentRunCount: runs.length,
    statuses: runs.map((r) => r.status),
    promptVersions: Array.from(new Set(runs.map((r) => r.prompt_version))),
    models: Array.from(new Set(runs.map((r) => r.model))),
    aiAgentAudits: audits.filter((a) => a.action === 'ai_agent').length,
    agentWriteAudits: audits.filter((a) => a.action === 'agent_write').map((a) => {
      try {
        return JSON.parse(a.detail).tool
      } catch {
        return a.action
      }
    }),
    runModeLabels: Array.from(document.querySelectorAll('.admin-table .mode-chip')).map((e) => e.textContent.trim())
  }
})

// 11) 自动断言（脚本退出码 = 是否有断言失败）
const checks = {
  card: !!(results.initial && results.initial.pending === null),
  readToday: results.readToday?.steps?.length === 1 && results.readToday.steps[0].title === '查询任务' && results.readToday.steps[0].cls.includes('is-read') && results.readToday.answer.includes('今天最急的三件事'),
  readStats: results.readStats?.steps?.length === 2 && results.readStats.steps[0].title === '查看本周统计' && results.readStats.steps[1].title === '检查时间冲突' && results.readStats.answer.includes('冲突'),
  reschedPending: results.reschedPending?.pending?.title.includes('调整截止时间') && results.reschedPending.steps.length === 2 && results.reschedPending.steps[1].cls.includes('is-pending'),
  reschedDone: results.reschedDone?.pending === null && results.reschedDone.steps[1].cls.includes('is-ok') && results.reschedDone.answer.includes('已把《'),
  reschedDb: results.dbAfterResched.found,
  createPending: results.createPending?.pending?.title.includes('新建任务') && results.createPending.pending.desc.includes('完成概率论 P78 习题'),
  createDone: results.createDone?.pending === null && results.createDone.steps[0].cls.includes('is-ok'),
  createDb: results.dbAfterCreate.found && results.dbAfterCreate.due_at === results.dbAfterCreate.expectedDue && results.dbAfterCreate.course === '概率论' && results.dbAfterCreate.effort_min === 40,
  deny: results.denyPending?.pending?.title.includes('调整截止时间') && results.denyDone.pending === null && results.denyDone.steps[1].cls.includes('is-denied') && results.denyDone.answer.includes('已取消') && results.dbAfterDeny.unchanged,
  restore: results.restoredCard?.pending?.title.includes('调整截止时间') && results.restoreDone?.pending === null && results.dbAfterRestore.matched,
  notFound: results.notFound?.pending === null && results.notFound.steps[0]?.cls.includes('is-error') && results.notFound.answer.includes('没找到'),
  rateLimited: results.rateLimited?.steps?.length === 0 && results.rateLimited.errors.join(' ').includes('请求过于频繁'),
  retryOnce: results.retryOnce?.steps?.length === 1 && results.retryOnce.answer.includes('重试一次后成功') && results.retryOnce.errors.length === 0,
  maxSteps: results.maxSteps?.steps?.length === 8 && results.maxSteps.errors.join(' ').includes('超过 8 步'),
  adminRuns: results.adminRuns.agentRunCount >= 6 && results.adminRuns.promptVersions.includes('cs-agent-v1.0') && results.adminRuns.agentWriteAudits.includes('update_task_due') && results.adminRuns.agentWriteAudits.includes('create_task') && results.adminRuns.runModeLabels.every((x) => x === '智能体' || x === '失败' || x === '成功'),
  firstRequestTools: firstRequest?.hasTools && firstRequest.toolNames.length === 8 && firstRequest.toolChoice === 'auto' && firstRequest.systemHasConfirmRule && firstRequest.systemHasNow,
  noPageErrors: errors.filter((e) => e.startsWith('pageerror')).length === 0
}

const failed = Object.entries(checks).filter(([, v]) => !v).map(([k]) => k)
console.log(
  JSON.stringify(
    {
      checks,
      failed,
      firstRequest,
      reschedLabel,
      db: { afterResched: results.dbAfterResched, afterCreate: results.dbAfterCreate, afterDeny: results.dbAfterDeny, afterRestore: results.dbAfterRestore },
      snapshots: {
        readToday: { steps: results.readToday?.steps, answer: results.readToday?.answer },
        readStats: { steps: results.readStats?.steps, answer: results.readStats?.answer },
        reschedPending: results.reschedPending?.pending,
        reschedDone: { steps: results.reschedDone?.steps, answer: results.reschedDone?.answer, meta: results.reschedDone?.meta },
        createPending: results.createPending?.pending,
        denyPending: results.denyPending?.pending,
        denyDone: { steps: results.denyDone?.steps, answer: results.denyDone?.answer },
        restore: { restoredPending: results.restoredCard?.pending?.title, done: results.restoreDone?.answer },
        notFound: { steps: results.notFound?.steps, answer: results.notFound?.answer },
        rateLimited: { errors: results.rateLimited?.errors },
        retryOnce: { steps: results.retryOnce?.steps?.length, answer: results.retryOnce?.answer },
        maxSteps: { stepCount: results.maxSteps?.steps?.length, errors: results.maxSteps?.errors }
      },
      adminRuns: results.adminRuns,
      totalCalls: calls,
      callLog: callLog.slice(-14),
      errors
    },
    null,
    2
  )
)

await app.close()
server.close()
fs.rmSync(dataDir, { recursive: true, force: true })
process.exit(failed.length ? 1 : 0)
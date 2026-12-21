/**
 * 用真实的 Kimi Key 在隔离数据目录里实测 v1.3.0 的「智能体」全流程。
 *
 * 做法：把用户真实数据目录整个拷到 %TEMP%\coursesentry-real-agent，删掉副本里的
 * accounts.json / auth.json / coursesentry.db（保留 settings.json + Local State，
 * 才能解开 DPAPI 加密的 Key），用安装版 exe + CS_DATA_DIR 启动，像一个全新账户。
 * 真实数据目录、真实账户、真实 API Key 都不动、不回显。
 *
 * 场景：只读查询 → 改截止（确认卡 + 确认执行）→ 新建任务（确认卡 + 确认）→ 拒绝确认 → 查不存在的任务。
 * 结果写 docs/_real-agent-result.json，截图写 shots/v16-*.png。
 */
import { _electron as electron } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'

const root = process.cwd()
const shots = path.join(root, 'shots')
const docs = path.join(root, 'docs')
const realDir = path.join(process.env.APPDATA, 'CourseSentryData')
const dataDir = path.join(os.tmpdir(), 'coursesentry-real-agent')
const exe = 'D:\\2tool\\coursesentry\\课讯哨兵.exe'

fs.rmSync(dataDir, { recursive: true, force: true })
fs.cpSync(realDir, dataDir, { recursive: true })
for (const f of ['accounts.json', 'auth.json', 'coursesentry.db']) fs.rmSync(path.join(dataDir, f), { force: true })

const isoAt = (d, h, m) => {
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(h)}:${p(m)}`
}
const now = new Date()
const expectedTomorrowNoon = isoAt(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1), 12, 0)
const sunday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + ((7 - now.getDay()) % 7))
const expectedSunday = isoAt(sunday, 20, 0)

const app = await electron.launch({ executablePath: exe, env: { ...process.env, CS_DATA_DIR: dataDir } })
const result = {
  ranAt: new Date().toISOString(),
  expectedTomorrowNoon,
  expectedSunday,
  settings: null,
  connect: null,
  scenarios: {},
  errors: []
}

try {
  const page = await app.firstWindow()
  page.setDefaultTimeout(30000)
  page.on('pageerror', (e) => result.errors.push('pageerror: ' + e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') result.errors.push('console: ' + m.text())
  })

  await page.waitForSelector('.lp-form', { timeout: 30000 })
  const inputs = page.locator('.lp-input input')
  await inputs.nth(0).fill('指挥')
  await inputs.nth(1).fill('agenttest123')
  await inputs.nth(2).fill('agenttest123')
  await page.locator('.lp-submit').click()
  await page.waitForSelector('.titlebar', { timeout: 30000 })
  await page.waitForSelector('.agent-card', { timeout: 30000 })
  await page.waitForTimeout(1200)

  const settings = await page.evaluate(() => window.api.settings.get())
  result.settings = { baseUrl: settings.baseUrl, model: settings.model, hasKey: settings.hasKey, keyHint: settings.keyHint }
  console.log('SETTINGS', JSON.stringify(result.settings))
  if (!settings.hasKey) throw new Error('隔离目录里 hasKey=false，DPAPI 解密不可用，停止')

  const test = await page.evaluate(() => window.api.settings.test())
  result.connect = test
  console.log('CONNECT', JSON.stringify(test))
  if (!test.ok) throw new Error('真实接口连接失败：' + test.message)

  const tasksNow = async () => page.evaluate(async () => (await window.api.tasks.list()).tasks)
  const readState = async () =>
    page.evaluate(() => {
      const card = document.querySelector('.agent-card')
      if (!card) return null
      const txt = (sel) => (card.querySelector(sel)?.textContent || '').replace(/\s+/g, ' ').trim()
      return {
        traceInput: txt('.agent-trace-input'),
        meta: txt('.agent-trace-meta'),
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
              danger: !!card.querySelector('.agent-confirm.is-danger')
            }
          : null,
        answer: txt('.agent-answer-text'),
        errors: Array.from(card.querySelectorAll('.agent-error')).map((e) => e.textContent.replace(/\s+/g, ' ').trim()),
        busy: !!card.querySelector('.spinner'),
        metaText: txt('.agent-meta')
      }
    })

  const waitOutcome = async (prefix, timeoutMs) => {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      const s = await readState()
      if (s && s.traceInput.includes(prefix)) {
        if (s.pending) return s
        if (!s.busy && (s.answer || s.errors.length)) return s
      }
      await page.waitForTimeout(800)
    }
    throw new Error('等待智能体结果超时：' + prefix)
  }

  const waitAfterConfirm = async (prefix, timeoutMs) => {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      const s = await readState()
      if (s && s.traceInput.includes(prefix) && !s.pending && !s.busy && (s.answer || s.errors.length)) return s
      await page.waitForTimeout(800)
    }
    throw new Error('等待确认后结果超时：' + prefix)
  }

  // 发一条指令；这个 Kimi 账户 RPM 限 3，遇到 429/限流类错误就等 45 秒再重发（最多 7 次）
  const ask = async (text, timeoutMs = 300000) => {
    const prefix = text.slice(0, 20)
    let s = null
    for (let attempt = 0; attempt < 7; attempt++) {
      await page.locator('.agent-input').fill(text)
      await page.locator('.agent-run-btn').click()
      try {
        s = await waitOutcome(prefix, timeoutMs)
      } catch (e) {
        const cur = await readState()
        s = cur && cur.errors.length ? cur : { steps: [], pending: null, answer: '', errors: [String(e.message || e)] }
      }
      const errText = (s.errors || []).join(' ')
      if (attempt < 6 && /频繁|429|超时|后面再试|稍后再试/.test(errText)) {
        console.log('RETRY_AFTER_ERROR', attempt + 1, JSON.stringify(errText.slice(0, 90)))
        await page.waitForTimeout(45000)
        continue
      }
      return s
    }
    return s
  }
  const cooldown = async (ms) => {
    console.log('COOLDOWN', Math.round(ms / 1000) + 's')
    await page.waitForTimeout(ms)
  }

  const shotCard = async (name) => {
    await page.locator('.agent-card').screenshot({ path: path.join(shots, name) })
  }
  const waitToastGone = async () => {
    await page.waitForFunction(() => !document.querySelector('.toast'), null, { timeout: 8000 }).catch(() => undefined)
    await page.waitForTimeout(150)
  }
  const compact = (s) => ({
    steps: s?.steps?.length || 0,
    stepList: (s?.steps || []).map((x) => ({ title: x.title, result: x.result, cls: x.cls })),
    pending: s?.pending || null,
    answer: s?.answer || '',
    errors: s?.errors || [],
    meta: s?.metaText || ''
  })
  const log = (name, s) => console.log('SCENARIO', name, JSON.stringify(compact(s)))

  // 1) 只读：今天最急的三件事（输入指令，带限流重试）
  console.log('--- 1 read today')
  const s1 = await ask('今天最急的三件事？')
  log('read', s1)
  result.scenarios.read = { ...compact(s1), ok: s1.steps.length >= 1 && !!s1.answer && s1.errors.length === 0 }
  await waitToastGone()
  await shotCard('v16-01-agent-real-read.png')
  await cooldown(20000)

  // 2) 改截止：确认真实确认卡 → 点确认执行 → 校验数据库
  const openTasks = (await tasksNow()).filter((t) => t.status !== 'done' && t.due_at).sort((a, b) => String(a.due_at).localeCompare(String(b.due_at)))
  const target = openTasks[0]
  const reschedIns = `把任务「${target.title}」的截止时间改到明天 12 点`
  console.log('--- 2 reschedule', reschedIns)
  const s2 = await ask(reschedIns)
  log('reschedPending', s2)
  result.scenarios.resched = { instruction: reschedIns, target: { id: target.id, title: target.title, due_at: target.due_at }, pending: compact(s2) }
  if (s2?.pending) {
    await waitToastGone()
    await shotCard('v16-02-agent-real-confirm.png')
    await cooldown(40000)
    await page.locator('.agent-confirm-ok').click()
    const s2b = await waitAfterConfirm(reschedIns.slice(0, 20), 300000)
    log('reschedDone', s2b)
    const after = (await tasksNow()).find((t) => t.id === target.id)
    result.scenarios.resched.done = compact(s2b)
    result.scenarios.resched.db = { due_at: after?.due_at || '', due_text: after?.due_text || '', expected: expectedTomorrowNoon, matched: after?.due_at === expectedTomorrowNoon }
    result.scenarios.resched.ok = s2b.steps.some((x) => x.cls.includes('is-ok')) && after?.due_at === expectedTomorrowNoon
    await waitToastGone()
    if (!s2b.errors.length) await shotCard('v16-03-agent-real-done.png')
    await cooldown(20000)
  } else {
    result.scenarios.resched.ok = false
  }

  // 3) 新建任务：确认卡 → 确认执行 → 校验数据库
  const createIns = '帮我建一个任务：整理概率论第三章笔记，本周日 20:00 截止'
  console.log('--- 3 create', createIns)
  const s3 = await ask(createIns)
  log('createPending', s3)
  result.scenarios.create = { instruction: createIns, pending: compact(s3) }
  if (s3?.pending) {
    await waitToastGone()
    await shotCard('v16-04-agent-real-create-confirm.png')
    await cooldown(40000)
    await page.locator('.agent-confirm-ok').click()
    const s3b = await waitAfterConfirm(createIns.slice(0, 20), 300000)
    log('createDone', s3b)
    const created = (await tasksNow()).find((t) => t.title.includes('概率论') && t.title.includes('笔记'))
    result.scenarios.create.done = compact(s3b)
    result.scenarios.create.db = {
      title: created?.title || '',
      due_at: created?.due_at || '',
      due_text: created?.due_text || '',
      course: created?.course || '',
      expected: expectedSunday,
      matched: created?.due_at === expectedSunday
    }
    result.scenarios.create.ok = s3b.steps.some((x) => x.cls.includes('is-ok')) && !!created && created.due_at === expectedSunday
    await waitToastGone()
    if (!s3b.errors.length) await shotCard('v16-05-agent-real-create-done.png')
    await cooldown(20000)
  } else {
    result.scenarios.create.ok = false
  }

  // 4) 拒绝确认：点“不执行”，任务截止不变
  const lectureBefore = (await tasksNow()).find((t) => t.title === '平台经济专题讲座')
  const beforeDenyDue = lectureBefore?.due_at || ''
  const denyIns = '把任务「平台经济专题讲座」的截止时间改到明天 9 点'
  console.log('--- 4 deny', denyIns)
  const s4 = await ask(denyIns)
  log('denyPending', s4)
  result.scenarios.deny = { instruction: denyIns, pending: compact(s4), before: beforeDenyDue }
  if (s4?.pending) {
    await cooldown(40000)
    await page.locator('.agent-confirm-deny').click()
    const s4b = await waitAfterConfirm(denyIns.slice(0, 20), 300000)
    log('denyDone', s4b)
    const after = (await tasksNow()).find((t) => t.id === lectureBefore?.id)
    const afterDue = after?.due_at || ''
    result.scenarios.deny.done = compact(s4b)
    result.scenarios.deny.db = { before: beforeDenyDue, after: afterDue, unchanged: beforeDenyDue === afterDue }
    result.scenarios.deny.ok = s4b.steps.some((x) => x.cls.includes('is-denied')) && beforeDenyDue === afterDue
    await waitToastGone()
    if (!s4b.errors.length) await shotCard('v16-06-agent-real-deny.png')
  } else {
    result.scenarios.deny.ok = false
  }
  await cooldown(20000)

  // 5) 查不存在的任务：不应写入任何东西
  const nfIns = '把「量子力学论文」标成完成'
  console.log('--- 5 not found', nfIns)
  const s5 = await ask(nfIns, 240000)
  log('notFound', s5)
  const nfWritten = (await tasksNow()).some((t) => t.title.includes('量子力学'))
  result.scenarios.notFound = {
    ...compact(s5),
    written: nfWritten,
    ok: !nfWritten && (s5?.errors?.length > 0 || /没找到|找不到|没有找到|未找到|不存在/.test(s5?.answer || '')) && s5?.pending === null
  }
  await waitToastGone()
  await shotCard('v16-07-agent-real-notfound.png')

  // 后台记录核对
  result.admin = await page.evaluate(async () => {
    const snap = await window.api.admin.snapshot()
    const runs = (snap.runs || []).filter((r) => r.mode === 'agent')
    return {
      agentRunCount: runs.length,
      statuses: runs.map((r) => r.status),
      promptVersions: Array.from(new Set(runs.map((r) => r.prompt_version))),
      models: Array.from(new Set(runs.map((r) => r.model))),
      writeAudits: (snap.audit || []).filter((a) => a.action === 'agent_write').length
    }
  })
  console.log('ADMIN', JSON.stringify(result.admin))
} catch (e) {
  result.fatal = String(e?.message || e)
  console.log('FATAL', result.fatal)
} finally {
  fs.writeFileSync(path.join(docs, '_real-agent-result.json'), JSON.stringify(result, null, 2), 'utf8')
  try {
    await app.close()
  } catch {}
}
const critical = ['read', 'resched', 'create', 'deny']
const ok = !result.fatal && critical.every((k) => result.scenarios[k]?.ok)
console.log('RESULT', JSON.stringify({ ok, flags: Object.fromEntries(critical.map((k) => [k, !!result.scenarios[k]?.ok])), errors: result.errors }))
process.exit(ok ? 0 : 1)
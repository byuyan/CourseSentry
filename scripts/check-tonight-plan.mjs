import { _electron as electron } from 'playwright-core'
import http from 'node:http'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'

const root = process.cwd()
const shots = path.join(root, 'shots')
fs.mkdirSync(shots, { recursive: true })

let lastBody = ''
const server = http.createServer((req, res) => {
  let body = ''
  req.on('data', (chunk) => (body += chunk))
  req.on('end', () => {
    lastBody = body
    const payload = JSON.parse(body)
    const content = payload.messages?.[1]?.content || ''
    const windowMatch = content.match(/从 (\d{2}:\d{2}) 到 (\d{2}:\d{2})/)
    const taskMatch = content.match(/下面是本地任务表里的未完成任务[\s\S]*?\n(\[[\s\S]*?\])\n\n请排/)
    const tasks = taskMatch ? JSON.parse(taskMatch[1]) : []
    const start = windowMatch?.[1] || '19:00'
    const end = windowMatch?.[2] || '21:00'
    const toMin = (t) => {
      const [h, m] = t.split(':').map(Number)
      return h * 60 + m
    }
    const toClock = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
    const startMin = toMin(start)
    const endMin = toMin(end)
    const slices = [
      { start: startMin, end: Math.min(startMin + 35, endMin), task: tasks[0], action: '打开实验代码，先跑通 BP 前向传播', reason: '本周三 23:59 截止，先跑通最小版本' },
      { start: Math.min(startMin + 40, endMin), end: Math.min(startMin + 80, endMin), task: tasks[1] || tasks[0], action: '在实验楼 A302 拉取镜像，启动 3 节点集群', reason: '本周四 20:00 交，今晚先把环境跑起来' },
      { start: Math.min(startMin + 85, endMin), end: Math.min(startMin + 110, endMin), task: tasks[2] || tasks[0], action: '整理讲座提纲，确认明理南 105 的签到时间', reason: '明天 16:00 开始，先做准备' }
    ].filter((b) => b.task && b.end > b.start)
    const plan = {
      headline: '今晚先啃最急的，再补报告框架',
      blocks: slices.map((b) => ({
        start: toClock(b.start),
        end: toClock(b.end),
        task_id: b.task.id,
        title: b.task.title,
        action: b.action,
        reason: b.reason
      })),
      closing: '报告正文还没排进去，明早先写 200 字，别等到周四晚上。'
    }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(plan) } }] }))
  })
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const port = server.address().port

const dataDir = path.join(os.tmpdir(), 'coursesentry-tonight-plan-check')
fs.rmSync(dataDir, { recursive: true, force: true })
fs.mkdirSync(dataDir, { recursive: true })
fs.writeFileSync(path.join(dataDir, 'settings.json'), JSON.stringify({
  baseUrl: `http://127.0.0.1:${port}/v1`,
  model: 'mock-planner',
  apiKey: 'plain:test-key',
  demoMode: false,
  privacyMask: false,
  remindEnabled: false,
  promptVersion: 'cs-extract-v2.0'
}, null, 2))

const app = await electron.launch({
  args: ['.'],
  cwd: root,
  env: { ...process.env, CS_DATA_DIR: dataDir, CS_SEED: '1' }
})
const page = await app.firstWindow()
const errors = []
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()) })

await page.waitForSelector('.lp-form', { timeout: 20000 })
const inputs = page.locator('.lp-input input')
await inputs.nth(0).fill('宇彬')
await inputs.nth(1).fill('coursesentry')
await inputs.nth(2).fill('coursesentry')
await page.locator('.lp-submit').click()
await page.waitForSelector('.titlebar', { timeout: 20000 })
await page.waitForTimeout(900)
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0]
  if (win) win.setSize(1200, 1000)
})

await page.locator('.tonight-card').waitFor({ timeout: 20000 })
await page.getByRole('button', { name: '让 AI 排一下' }).click()
await page.locator('.tonight-plan').waitFor({ timeout: 30000 })
await page.waitForTimeout(700)

const blocks = await page.locator('.tonight-block').count()
const text = await page.locator('.tonight-result').innerText()
await page.screenshot({ path: path.join(shots, 'v13-06-tonight-plan.png') })

console.log(JSON.stringify({
  blocks,
  text,
  requestHasInstruction: lastBody.includes('今晚') && lastBody.includes('不能编造'),
  errors
}, null, 2))

await app.close()
server.close()

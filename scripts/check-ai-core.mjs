import { _electron as electron } from 'playwright-core'
import http from 'node:http'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'

const root = process.cwd()
const shots = path.join(root, 'shots')
fs.mkdirSync(shots, { recursive: true })

const reply = {
  course: '概率论与数理统计',
  summary: '第三章作业，下周一交',
  items: [{
    title: '做第三章 P78 习题',
    kind: '作业',
    due_text: '下周一 18:00',
    location: '作业本',
    evidence: '下周一 18:00 前把 P78 习题 3.5—3.12 做在作业本上',
    effort_min: 45,
    steps: ['先做 P78 的 3.5-3.8', '再做 3.9-3.12 并核对答案', '把作业本装进书包，周三课上交'],
    next_action: '翻到 P78，先做 3.5-3.8'
  }]
}

let lastBody = ''
const plainReply = '本周新增了 7 项任务，完成了 1 项，节奏比上周稳一些。最需要关注的是概率论第三章作业，截止只剩 2 天，还没有拆出第一步。下周先翻开 P78，把 3.5-3.8 做完，别等到最后一天。'
const server = http.createServer((req, res) => {
  let body = ''
  req.on('data', (chunk) => (body += chunk))
  req.on('end', () => {
    lastBody = body
    res.writeHead(200, { 'Content-Type': 'application/json' })
    const wantsJson = body.includes('"response_format"')
    res.end(JSON.stringify({
      choices: [{ message: { content: wantsJson ? JSON.stringify(reply) : plainReply } }]
    }))
  })
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const port = server.address().port

function writeSettings(dir) {
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({
    baseUrl: `http://127.0.0.1:${port}/v1`,
    model: 'mock-extractor',
    apiKey: 'plain:test-key',
    demoMode: false,
    privacyMask: false,
    remindEnabled: false,
    promptVersion: 'cs-extract-v2.0'
  }, null, 2))
}

async function setup(page) {
  await page.waitForSelector('.lp-form', { timeout: 20000 })
  const inputs = page.locator('.lp-input input')
  await inputs.nth(0).fill('宇彬')
  await inputs.nth(1).fill('coursesentry')
  await inputs.nth(2).fill('coursesentry')
  await page.locator('.lp-submit').click()
  await page.waitForSelector('.titlebar', { timeout: 20000 })
  await page.waitForTimeout(900)
}

const dataDir = path.join(os.tmpdir(), 'coursesentry-ai-core-check')
fs.rmSync(dataDir, { recursive: true, force: true })
writeSettings(dataDir)

const app = await electron.launch({
  args: ['.'],
  cwd: root,
  env: { ...process.env, CS_DATA_DIR: dataDir, CS_SEED: '1' }
})
const page = await app.firstWindow()
const errors = []
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()) })

await setup(page)
await page.locator('.nav-item').filter({ hasText: '导入通知' }).click()
await page.waitForTimeout(500)
await page.locator('.segmented button').filter({ hasText: '粘贴文本' }).click()
await page.locator('.sample-chip').filter({ hasText: '作业通知' }).click()
await page.locator('button').filter({ hasText: '交给 AI 识别' }).click()
await page.waitForSelector('.ai-plan', { timeout: 20000 })
await page.waitForTimeout(400)

const planText = await page.locator('.ai-plan').first().innerText()
await page.screenshot({ path: path.join(shots, 'v13-01-ai-plan-review.png') })

await page.locator('button').filter({ hasText: '确认并生成任务' }).click()
await page.waitForTimeout(1200)
const newRow = page.locator('.task-row').filter({ hasText: '做第三章 P78 习题' })
const chip = await newRow.locator('.ai-plan-chip').innerText()
await page.screenshot({ path: path.join(shots, 'v13-02-ai-plan-tasks.png') })

const reqHasPrompt = lastBody.includes('执行拆解') && lastBody.includes('effort_min')
const pageHasDemo = (await page.locator('body').innerText()).includes('演示模式')

await page.locator('.nav-item').filter({ hasText: '周报与复盘' }).click()
await page.waitForTimeout(600)
await page.getByRole('button', { name: '重新生成' }).click()
await page.waitForTimeout(1200)
const weeklyBadge = await page.locator('.summary-card .badge').first().innerText()
const weeklyText = await page.locator('.summary-text').innerText()
await page.waitForTimeout(2500)
await page.screenshot({ path: path.join(shots, 'v12-06-weekly-top3.png') })

await app.close()
server.close()

// 没有 Key 时必须挡住主线
const blockedDir = path.join(os.tmpdir(), 'coursesentry-ai-blocked-check')
fs.rmSync(blockedDir, { recursive: true, force: true })
const app2 = await electron.launch({
  args: ['.'],
  cwd: root,
  env: { ...process.env, CS_DATA_DIR: blockedDir, CS_SEED: '1' }
})
const page2 = await app2.firstWindow()
await setup(page2)
await page2.locator('.nav-item').filter({ hasText: '导入通知' }).click()
await page2.waitForTimeout(500)
await page2.locator('.segmented button').filter({ hasText: '粘贴文本' }).click()
await page2.locator('.sample-chip').filter({ hasText: '作业通知' }).click()
await page2.locator('button').filter({ hasText: '交给 AI 识别' }).click()
await page2.waitForTimeout(300)
const blockedText = await page2.locator('.warn-strip.is-danger').last().innerText()
await page2.screenshot({ path: path.join(shots, 'v13-03-ai-required.png') })
await app2.close()

console.log(JSON.stringify({
  planText,
  chip,
  reqHasPrompt,
  pageHasDemo,
  weeklyBadge,
  weeklyText,
  blockedText,
  errors
}, null, 2))

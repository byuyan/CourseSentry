import { _electron as electron } from 'playwright-core'
import http from 'node:http'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'

const root = process.cwd()
const shots = path.join(root, 'shots')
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
const server = http.createServer((req, res) => {
  req.resume()
  req.on('end', () => {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }] }))
  })
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const port = server.address().port

const dataDir = path.join(os.tmpdir(), 'coursesentry-ai-installed-check')
fs.rmSync(dataDir, { recursive: true, force: true })
fs.mkdirSync(dataDir, { recursive: true })
fs.writeFileSync(path.join(dataDir, 'settings.json'), JSON.stringify({
  baseUrl: `http://127.0.0.1:${port}/v1`,
  model: 'mock-extractor',
  apiKey: 'plain:test-key',
  demoMode: false,
  privacyMask: false,
  remindEnabled: false
}, null, 2))

const app = await electron.launch({
  executablePath: 'D:\\2tool\\coursesentry\\课讯哨兵.exe',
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
await page.waitForTimeout(800)
await page.locator('.nav-item').filter({ hasText: '导入通知' }).click()
await page.locator('.segmented button').filter({ hasText: '粘贴文本' }).click()
await page.locator('.sample-chip').filter({ hasText: '作业通知' }).click()
await page.locator('button').filter({ hasText: '交给 AI 识别' }).click()
await page.waitForSelector('.ai-plan', { timeout: 20000 })
const planText = await page.locator('.ai-plan').first().innerText()
await page.screenshot({ path: path.join(shots, 'v13-04-ai-plan-installed.png') })
await page.locator('button').filter({ hasText: '确认并生成任务' }).click()
await page.waitForTimeout(1200)
const row = page.locator('.task-row').filter({ hasText: '做第三章 P78 习题' })
const chip = await row.locator('.ai-plan-chip').innerText()
await page.screenshot({ path: path.join(shots, 'v13-05-ai-plan-installed-tasks.png') })

console.log(JSON.stringify({ planText, chip, errors }, null, 2))
await app.close()
server.close()

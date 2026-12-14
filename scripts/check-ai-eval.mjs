import { _electron as electron } from 'playwright-core'
import http from 'node:http'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'

const root = process.cwd()
const shots = path.join(root, 'shots')
fs.mkdirSync(shots, { recursive: true })

let calls = 0
const server = http.createServer((req, res) => {
  let body = ''
  req.on('data', (chunk) => (body += chunk))
  req.on('end', () => {
    calls++
    let raw = ''
    try {
      const payload = JSON.parse(body)
      raw = payload.messages?.[1]?.content || ''
    } catch {}
    const course = raw.match(/【(.+?)】/)?.[1] || '课程'
    const sentence = raw.split(/\n/).pop() || raw
    const payload = {
      course,
      summary: '评测样例',
      items: [{
        title: sentence.slice(0, 60),
        kind: '作业',
        due_text: sentence,
        location: '',
        evidence: sentence.slice(0, 80),
        effort_min: 45,
        steps: ['先读一遍通知，标出截止和交付物', '再按步骤完成，最后检查提交入口'],
        next_action: '先读通知，标出截止时间'
      }]
    }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(payload) } }] }))
  })
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const port = server.address().port

const dataDir = path.join(os.tmpdir(), 'coursesentry-eval-check')
fs.rmSync(dataDir, { recursive: true, force: true })
fs.mkdirSync(dataDir, { recursive: true })
fs.writeFileSync(path.join(dataDir, 'settings.json'), JSON.stringify({
  baseUrl: `http://127.0.0.1:${port}/v1`,
  model: 'mock-eval',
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

await page.locator('.nav-item').filter({ hasText: '设置' }).click()
await page.locator('.eval-card').waitFor({ timeout: 20000 })
await page.getByRole('button', { name: '运行 20 条对照评测' }).click()
await page.locator('.eval-report').waitFor({ timeout: 120000 })
await page.waitForTimeout(500)

const summary = await page.locator('.eval-summary').innerText()
const metrics = await page.locator('.eval-metrics').innerText()
const rows = await page.locator('.eval-table tbody tr').count()
await page.screenshot({ path: path.join(shots, 'v13-07-ai-eval-mock.png') })

console.log(JSON.stringify({ calls, rows, summary, metrics, errors }, null, 2))
await app.close()
server.close()

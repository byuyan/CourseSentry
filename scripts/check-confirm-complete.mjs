import { _electron as electron } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'

const root = process.cwd()
const shots = path.join(root, 'shots')
fs.mkdirSync(shots, { recursive: true })

const dataDir = path.join(os.tmpdir(), 'coursesentry-confirm-check')
fs.rmSync(dataDir, { recursive: true, force: true })
fs.mkdirSync(dataDir, { recursive: true })

const app = await electron.launch({
  args: ['.'],
  cwd: root,
  env: { ...process.env, CS_DATA_DIR: dataDir, CS_SEED: '1' }
})
const page = await app.firstWindow()
const errors = []
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()) })

await page.waitForSelector('.lp-form', { timeout: 15000 })
const inputs = page.locator('.lp-input input')
await inputs.nth(0).fill('宇彬')
await inputs.nth(1).fill('coursesentry')
await inputs.nth(2).fill('coursesentry')
await page.locator('.lp-submit').click()
await page.waitForSelector('.titlebar', { timeout: 15000 })
await page.waitForTimeout(600)

await page.locator('.nav-item', { hasText: '任务板' }).first().click()
await page.waitForTimeout(500)

const beforeDone = await page.locator('.task-row.is-done').count()
const beforeRows = await page.locator('.task-row').count()
const firstTitle = await page.locator('.task-row .task-title').first().innerText()

await page.locator('.task-row .task-check').first().click()
await page.waitForSelector('.modal', { timeout: 5000 })
await page.waitForTimeout(250)
const modalTitle = await page.locator('.modal-title').innerText()
await page.screenshot({ path: path.join(shots, 'v12-33-confirm-complete.png') })

await page.getByRole('button', { name: '确认完成' }).click()
await page.waitForTimeout(700)
const afterDone = await page.locator('.task-row.is-done').count()
const afterRows = await page.locator('.task-row').count()
const modalStillOpen = await page.locator('.modal').count()

console.log(JSON.stringify({
  firstTitle,
  modalTitle,
  beforeDone,
  afterDone,
  beforeRows,
  afterRows,
  modalStillOpen,
  errors
}, null, 2))

await app.close()

import { _electron as electron } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'

const root = process.cwd()
const shots = path.join(root, 'shots')
const exe = 'D:\\2tool\\coursesentry\\课讯哨兵.exe'
const dataDir = path.join(os.tmpdir(), 'coursesentry-confirm-installed')
fs.rmSync(dataDir, { recursive: true, force: true })
fs.mkdirSync(dataDir, { recursive: true })

const app = await electron.launch({
  executablePath: exe,
  args: [],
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
await page.waitForTimeout(600)
await page.locator('.nav-item', { hasText: '任务板' }).first().click()
await page.waitForTimeout(500)

const beforeDone = await page.locator('.task-row.is-done').count()
await page.locator('.task-row .task-check').first().click()
await page.waitForSelector('.modal', { timeout: 5000 })
await page.waitForTimeout(800)
const modalTitle = await page.locator('.modal-title').innerText()
await page.screenshot({ path: path.join(shots, 'v12-34-confirm-complete-installed.png') })
await page.getByRole('button', { name: '确认完成' }).click()
await page.waitForTimeout(700)
const afterDone = await page.locator('.task-row.is-done').count()

console.log(JSON.stringify({ modalTitle, beforeDone, afterDone, errors }, null, 2))
await app.close()

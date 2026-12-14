import { _electron as electron } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'

const root = process.cwd()
const shots = path.join(root, 'shots')
const dataDir = path.join(os.tmpdir(), 'coursesentry-sidebar-installed-check')
fs.rmSync(dataDir, { recursive: true, force: true })
fs.mkdirSync(dataDir, { recursive: true })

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
await page.waitForTimeout(900)
await page.locator('.side-collapse').click()
await page.waitForTimeout(700)
const state = await page.locator('.app').getAttribute('data-sidebar')
const width = (await page.locator('.sidebar').boundingBox())?.width
await page.screenshot({ path: path.join(shots, 'v12-38-sidebar-installed-collapsed.png') })
console.log(JSON.stringify({ state, width, errors }, null, 2))
await app.close()

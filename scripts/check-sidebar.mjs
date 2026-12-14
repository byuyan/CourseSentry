import { _electron as electron } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'

const root = process.cwd()
const shots = path.join(root, 'shots')
fs.mkdirSync(shots, { recursive: true })
const dataDir = path.join(os.tmpdir(), 'coursesentry-sidebar-check')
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
await page.waitForTimeout(900)

const expandedBox = await page.locator('.sidebar').boundingBox()
await page.screenshot({ path: path.join(shots, 'v12-35-sidebar-expanded.png') })

await page.locator('.side-collapse').click()
await page.waitForTimeout(650)
const collapsedBox = await page.locator('.sidebar').boundingBox()
const state = await page.locator('.app').getAttribute('data-sidebar')
const labelVisible = await page.locator('.nav-label').first().isVisible()
await page.screenshot({ path: path.join(shots, 'v12-36-sidebar-collapsed.png') })

await page.locator('.sidebar .nav-item').filter({ hasText: '任务板' }).first().click()
await page.waitForTimeout(600)
await page.locator('.side-collapse').click()
await page.waitForTimeout(650)
await page.screenshot({ path: path.join(shots, 'v12-37-sidebar-tasks-glow.png') })

console.log(JSON.stringify({
  expandedWidth: expandedBox?.width,
  collapsedWidth: collapsedBox?.width,
  state,
  labelVisible,
  errors
}, null, 2))
await app.close()

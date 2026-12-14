import { _electron as electron } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'

const root = process.cwd()
const dataDir = path.join(os.tmpdir(), 'coursesentry-v12-check')
fs.rmSync(dataDir, { recursive: true, force: true })
fs.mkdirSync(dataDir, { recursive: true })

const app = await electron.launch({ args: ['.'], cwd: root, env: { ...process.env, CS_DATA_DIR: dataDir, CS_SEED: '1' } })
const page = await app.firstWindow()
const errors = []
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()) })

await page.waitForSelector('.lp-form', { timeout: 15000 })
await page.waitForTimeout(800)
await page.screenshot({ path: 'shots/v12-login-setup.png' })
console.log('login screenshot')

const inputs = page.locator('.lp-input input')
await inputs.nth(0).fill('宇彬')
await inputs.nth(1).fill('coursesentry')
await inputs.nth(2).fill('coursesentry')
await page.locator('.lp-submit').click()
await page.waitForSelector('.titlebar', { timeout: 15000 })
await page.waitForTimeout(900)
await page.screenshot({ path: 'shots/v12-dashboard.png' })
console.log('dashboard screenshot')

await page.locator('.nav-item', { hasText: '设置' }).first().click()
await page.waitForTimeout(600)
await page.screenshot({ path: 'shots/v12-settings-accounts.png', fullPage: true })
console.log('settings screenshot')

const newBtn = page.getByRole('button', { name: '新建另一个账户' })
if (await newBtn.count()) {
  await newBtn.click()
  await page.waitForTimeout(700)
  await page.waitForSelector('.lp-form', { timeout: 10000 })
  await page.screenshot({ path: 'shots/v12-login-accounts.png' })
  console.log('login accounts screenshot')
  await page.locator('.acct-chip-add').click()
  await page.waitForTimeout(400)
  const ri = page.locator('.lp-input input')
  await ri.nth(0).fill('林一')
  await ri.nth(1).fill('coursesentry')
  await ri.nth(2).fill('coursesentry')
  await page.locator('.lp-submit').click()
  await page.waitForSelector('.titlebar', { timeout: 15000 })
  await page.waitForTimeout(800)
  await page.screenshot({ path: 'shots/v12-dashboard-second.png' })
  console.log('second account dashboard')

  await page.locator('.nav-item', { hasText: '设置' }).first().click()
  await page.waitForTimeout(600)
  await page.screenshot({ path: 'shots/v12-settings-two-accounts.png', fullPage: true })
  console.log('two account settings')

  const switchBtn = page.locator('.acct-row', { hasText: '宇彬' }).first().getByRole('button', { name: '切换' })
  if (await switchBtn.count()) {
    await switchBtn.click()
    await page.waitForTimeout(900)
    await page.screenshot({ path: 'shots/v12-after-switch-click.png' })
    console.log('auth after switch:', JSON.stringify(await page.evaluate(() => window.api.auth.state())))
    console.log('toasts:', (await page.locator('.toast').allTextContents()).join(' | '))
    await page.waitForSelector('.lp-form', { timeout: 10000 })
    await page.waitForTimeout(500)
    await page.screenshot({ path: 'shots/v12-login-two-accounts.png' })
    await page.locator('.lp-input input').first().fill('coursesentry')
    await page.locator('.lp-submit').click()
    await page.waitForSelector('.titlebar', { timeout: 15000 })
    await page.waitForTimeout(700)
    await page.screenshot({ path: 'shots/v12-switched-back.png' })
    console.log('switched back')

    await page.locator('.nav-item', { hasText: '周报与复盘' }).first().click()
    await page.waitForTimeout(1200)
    await page.screenshot({ path: 'shots/v12-weekly-top3.png' })
    console.log('weekly top3')

    await page.locator('.nav-item', { hasText: '任务板' }).first().click()
    await page.waitForTimeout(500)
    const beforeDelete = await page.locator('.task-row').count()
    await page.locator('.task-row').first().getByTitle('删除').click()
    await page.waitForTimeout(300)
    await page.getByRole('button', { name: '确认删除' }).click()
    await page.waitForTimeout(600)
    await page.screenshot({ path: 'shots/v12-task-undo.png' })
    console.log('task undo strip')
    await page.getByRole('button', { name: '撤销删除' }).click()
    await page.waitForTimeout(500)
    const afterUndo = await page.locator('.task-row').count()
    console.log('task rows before/after undo:', beforeDelete, afterUndo)
    console.log('undo restore ok:', await page.locator('.warn-strip.is-info').count())
  } else {
    console.log('no switch button')
  }
} else {
  console.log('no new account button')
}

console.log('ERRORS:', errors.length ? errors.slice(0, 12).join('\n') : 'none')
await app.close()

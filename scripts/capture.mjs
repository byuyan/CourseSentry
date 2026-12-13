import { _electron as electron } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'

const root = process.cwd()
const shots = path.join(root, 'shots')
fs.mkdirSync(shots, { recursive: true })

const dataDir = path.join(os.tmpdir(), 'coursesentry-shots')
fs.rmSync(dataDir, { recursive: true, force: true })
fs.mkdirSync(dataDir, { recursive: true })

const app = await electron.launch({
  args: ['.'],
  cwd: root,
  env: { ...process.env, CS_DATA_DIR: dataDir, CS_SEED: '1' }
})
const page = await app.firstWindow()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text())
})

const shot = async (name, ms = 450) => {
  await page.waitForTimeout(ms)
  await page.screenshot({ path: path.join(shots, name + '.png') })
  console.log('shot', name)
}

const nav = async (label) => {
  await page.locator('.nav-item', { hasText: label }).first().click()
  await page.waitForTimeout(380)
}

// ---------- 首屏：本机账户创建 ----------
await page.waitForSelector('.lp-form', { timeout: 15000 })
await page.waitForTimeout(700)
await shot('17-login-setup', 300)

await page.locator('.lp-input input').nth(0).fill('宇彬')
await page.locator('.lp-input input').nth(1).fill('coursesentry')
await page.locator('.lp-input input').nth(2).fill('coursesentry')
await page.locator('.lp-submit').click()
await page.waitForSelector('.titlebar', { timeout: 15000 })
await page.waitForTimeout(900)

await shot('01-dashboard', 900)

await nav('导入通知')
await shot('02-import')

await page.getByRole('button', { name: '粘贴文本' }).click()
await page.waitForTimeout(200)
await page.locator('.sample-chip', { hasText: '作业通知' }).click()
await shot('03-import-preview')

await page.getByRole('button', { name: '交给 AI 识别' }).click()
await page.waitForSelector('.review-layout', { timeout: 20000 })
await shot('04-review', 4200)

if (await page.getByRole('button', { name: '仍然生成任务' }).count()) {
  await page.getByRole('button', { name: '仍然生成任务' }).click()
  await page.waitForTimeout(250)
}
await page.getByRole('button', { name: /确认并生成任务/ }).click()
await page.waitForTimeout(4200)
await shot('05-tasks')

await nav('周报与复盘')
await shot('06-weekly', 1200)

await nav('设置')
await shot('07-settings')
await page.getByRole('button', { name: '测试连接' }).click()
await shot('08-settings-error', 900)

await nav('任务板')
await page.locator('.chip', { hasText: '有冲突' }).click()
await shot('09-tasks-conflict', 500)

// 改期流程：再导入一次讲座改期样例
await nav('导入通知')
await page.getByRole('button', { name: '粘贴文本' }).click()
await page.locator('.sample-chip', { hasText: '讲座改期' }).click()
await page.getByRole('button', { name: '交给 AI 识别' }).click()
await page.waitForSelector('.review-layout', { timeout: 20000 })
await shot('10-review-update', 4200)

// ---------- 后台管理 ----------
await nav('后台管理')
await shot('18-admin-overview', 900)

await page.locator('.admin-tab', { hasText: '通知库' }).click()
await shot('19-admin-notices', 700)

await page.locator('.admin-table tbody tr', { hasText: '第三章作业' }).first().click()
await page.waitForTimeout(700)
await shot('20-admin-detail', 300)
await page.locator('.drawer-head .icon-btn').click()
await page.waitForTimeout(300)

await page.locator('.admin-tab', { hasText: '提取项' }).click()
await shot('21-admin-items', 600)

await page.locator('.admin-tab', { hasText: '审计日志' }).click()
await shot('22-admin-audit', 600)

await page.locator('.admin-tab', { hasText: 'AI 运行' }).click()
await shot('23-admin-runs', 600)

// ---------- 退出与再次登录 ----------
await nav('设置')
await page.getByRole('main').getByRole('button', { name: '退出并锁定' }).click()
await page.waitForSelector('.lp-form', { timeout: 10000 })
await page.waitForTimeout(600)
await shot('24-login-return', 300)

await page.locator('.lp-input input').nth(0).fill('coursesentry')
await page.locator('.lp-submit').click()
await page.waitForSelector('.titlebar', { timeout: 15000 })
await page.waitForTimeout(800)

// 空状态：换一个干净的数据目录
const emptyDir = path.join(os.tmpdir(), 'coursesentry-empty')
fs.rmSync(emptyDir, { recursive: true, force: true })
fs.mkdirSync(emptyDir, { recursive: true })
await app.close()

const app2 = await electron.launch({
  args: ['.'],
  cwd: root,
  env: { ...process.env, CS_DATA_DIR: emptyDir, CS_SEED: '0' }
})
const page2 = await app2.firstWindow()
await page2.waitForSelector('.lp-form', { timeout: 15000 })
await page2.locator('.lp-input input').nth(0).fill('宇彬')
await page2.locator('.lp-input input').nth(1).fill('coursesentry')
await page2.locator('.lp-input input').nth(2).fill('coursesentry')
await page2.locator('.lp-submit').click()
await page2.waitForSelector('.titlebar', { timeout: 15000 })
await page2.waitForTimeout(1400)
await page2.screenshot({ path: path.join(shots, '11-empty-dashboard.png') })
await page2.locator('.nav-item', { hasText: '任务板' }).first().click()
await page2.waitForTimeout(600)
await page2.screenshot({ path: path.join(shots, '12-empty-tasks.png') })
console.log('shot empty states')
await app2.close()

console.log('ERRORS:', errors.length ? errors.slice(0, 10).join('\n') : 'none')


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
  await page.waitForTimeout(350)
}

await page.waitForTimeout(1200)
await shot('01-dashboard')

await nav('导入通知')
await shot('02-import')

await page.getByText('粘贴文本', { exact: true }).click()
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
await page.getByText('粘贴文本', { exact: true }).click()
await page.locator('.sample-chip', { hasText: '讲座改期' }).click()
await page.getByRole('button', { name: '交给 AI 识别' }).click()
await page.waitForSelector('.review-layout', { timeout: 20000 })
await shot('10-review-update', 4200)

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
await page2.waitForTimeout(1400)
await page2.screenshot({ path: path.join(shots, '11-empty-dashboard.png') })
await page2.locator('.nav-item', { hasText: '任务板' }).first().click()
await page2.waitForTimeout(600)
await page2.screenshot({ path: path.join(shots, '12-empty-tasks.png') })
console.log('shot empty states')
await app2.close()

console.log('ERRORS:', errors.length ? errors.slice(0, 10).join('\n') : 'none')

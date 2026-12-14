import { _electron as electron } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'

const root = process.cwd()
const shots = path.join(root, 'shots')
fs.mkdirSync(shots, { recursive: true })

const dataDir = path.join(os.tmpdir(), 'coursesentry-v12-shots')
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

const shot = async (name, ms = 450) => {
  await page.waitForTimeout(ms)
  await page.screenshot({ path: path.join(shots, name + '.png') })
  console.log('shot', name)
}

const nav = async (label) => {
  await page.locator('.nav-item', { hasText: label }).first().click()
  await page.waitForTimeout(420)
}

await page.waitForSelector('.lp-form', { timeout: 15000 })
await shot('v12-17-login-setup', 700)

const fillSetup = async (name) => {
  const inputs = page.locator('.lp-input input')
  await inputs.nth(0).fill(name)
  await inputs.nth(1).fill('coursesentry')
  await inputs.nth(2).fill('coursesentry')
}

await fillSetup('宇彬')
await page.locator('.lp-submit').click()
await page.waitForSelector('.titlebar', { timeout: 15000 })
await page.waitForTimeout(800)
await shot('v12-01-dashboard', 500)

// 剪贴板导入：先写入系统剪贴板，再从页面读取
const clipText = `【数字经济概论】各位同学，本周五 23:59 前在学习通提交《平台经济调研报告》，PDF 格式，不少于 3000 字。`
await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), clipText)
await nav('导入通知')
await shot('v12-02-import')
await page.getByRole('button', { name: '粘贴文本' }).click()
await page.waitForTimeout(200)
await page.getByRole('button', { name: '读剪贴板' }).click()
await shot('v12-03-import-clipboard', 500)

await page.getByRole('button', { name: '交给 AI 识别' }).click()
await page.waitForSelector('.review-layout', { timeout: 20000 })
await shot('v12-04-review', 1500)

if (await page.getByRole('button', { name: '仍然生成任务' }).count()) {
  await page.getByRole('button', { name: '仍然生成任务' }).click()
  await page.waitForTimeout(250)
}
await page.getByRole('button', { name: /确认并生成任务/ }).click()
await page.waitForTimeout(1800)
await shot('v12-05-tasks')

await nav('周报与复盘')
await shot('v12-06-weekly-top3', 1000)

await nav('设置')
await shot('v12-07-settings')
await page.getByRole('button', { name: '测试连接' }).click()
await shot('v12-08-settings-error', 900)

await nav('任务板')
await page.locator('.chip', { hasText: '有冲突' }).click()
await shot('v12-09-tasks-conflict', 500)

// 改期样例
await nav('导入通知')
await page.getByRole('button', { name: '粘贴文本' }).click()
await page.waitForTimeout(200)
await page.locator('.sample-chip', { hasText: '讲座改期' }).click()
await page.getByRole('button', { name: '交给 AI 识别' }).click()
await page.waitForSelector('.review-layout', { timeout: 20000 })
await shot('v12-10-review-update', 1500)

// 后台
await nav('后台管理')
await shot('v12-18-admin-overview', 800)
await page.locator('.admin-tab', { hasText: '通知库' }).click()
await shot('v12-19-admin-notices', 600)
await page.locator('.admin-table tbody tr').first().click()
await page.waitForTimeout(700)
await shot('v12-20-admin-detail', 300)
await page.locator('.drawer-head .icon-btn').click()
await page.waitForTimeout(300)
await page.locator('.admin-tab', { hasText: '提取项' }).click()
await shot('v12-21-admin-items', 500)
await page.locator('.admin-tab', { hasText: '审计日志' }).click()
await shot('v12-22-admin-audit', 500)
await page.locator('.admin-tab', { hasText: 'AI 运行' }).click()
await shot('v12-23-admin-runs', 500)

// 退出，回到登录页；再注册第二个账户
await nav('设置')
await page.getByRole('main').getByRole('button', { name: '退出并锁定' }).click()
await page.waitForSelector('.lp-form', { timeout: 10000 })
await shot('v12-24-login-return', 500)

await page.getByRole('button', { name: '再开一个账户' }).click()
await page.waitForTimeout(300)
await shot('v12-26-login-register', 300)
await fillSetup('林一')
await page.locator('.lp-submit').click()
await page.waitForSelector('.titlebar', { timeout: 15000 })
await page.waitForTimeout(800)
await shot('v12-27-dashboard-second-account', 400)

await nav('设置')
await shot('v12-28-settings-two-accounts', 500)
await page.getByRole('main').getByRole('button', { name: '退出并锁定' }).click()
await page.waitForSelector('.lp-form', { timeout: 10000 })
await shot('v12-25-login-dynamic', 500)

// 登录页上切换到宇彬
await page.locator('.acct-chip', { hasText: '宇彬' }).first().click()
await page.waitForTimeout(300)
await page.locator('.lp-input input').first().fill('coursesentry')
await page.locator('.lp-submit').click()
await page.waitForSelector('.titlebar', { timeout: 15000 })
await page.waitForTimeout(700)

// 撤销删除
await nav('任务板')
await page.locator('.task-row').first().getByTitle('删除').click()
await page.waitForTimeout(300)
await page.getByRole('button', { name: '确认删除' }).click()
await page.waitForTimeout(500)
await shot('v12-29-task-undo', 300)
await page.getByRole('button', { name: '撤销删除' }).click()
await page.waitForTimeout(400)

// OCR：把样例截图通过拖拽送进导入页
const samplePath = path.join(root, 'resources', 'samples', 'notice-sample.png')
const sampleB64 = fs.readFileSync(samplePath).toString('base64')
await nav('导入通知')
await page.evaluate(({ b64, name }) => {
  const binary = atob(b64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  const file = new File([bytes], name, { type: 'image/png' })
  const dt = new DataTransfer()
  dt.items.add(file)
  const zone = document.querySelector('.dropzone')
  if (!zone) throw new Error('dropzone not found')
  zone.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }))
}, { b64: sampleB64, name: 'notice-sample.png' })
await page.waitForTimeout(5000)
await shot('v12-13-ocr-result', 300)
const extract = page.getByRole('button', { name: '交给 AI 识别' })
if (await extract.count()) {
  await extract.click()
  await page.waitForSelector('.review-layout', { timeout: 20000 })
  await shot('v12-14-ocr-review', 1500)
}

// 空状态：换一个没有种子数据的目录
const emptyDir = path.join(os.tmpdir(), 'coursesentry-v12-empty')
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
const inputs2 = page2.locator('.lp-input input')
await inputs2.nth(0).fill('宇彬')
await inputs2.nth(1).fill('coursesentry')
await inputs2.nth(2).fill('coursesentry')
await page2.locator('.lp-submit').click()
await page2.waitForSelector('.titlebar', { timeout: 15000 })
await page2.waitForTimeout(1000)
await page2.screenshot({ path: path.join(shots, 'v12-11-empty-dashboard.png') })
await page2.locator('.nav-item', { hasText: '任务板' }).first().click()
await page2.waitForTimeout(600)
await page2.screenshot({ path: path.join(shots, 'v12-12-empty-tasks.png') })
console.log('shot empty states')
await app2.close()

console.log('ERRORS:', errors.length ? errors.slice(0, 10).join('\n') : 'none')

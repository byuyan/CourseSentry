import { _electron as electron } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'

const root = process.cwd()
const shots = path.join(root, 'shots')
const exe = 'D:\\2tool\\coursesentry\\课讯哨兵.exe'
const dataDir = path.join(os.tmpdir(), 'coursesentry-packaged-v12')
fs.rmSync(dataDir, { recursive: true, force: true })
fs.mkdirSync(dataDir, { recursive: true })

const app = await electron.launch({
  executablePath: exe,
  env: { ...process.env, CS_DATA_DIR: dataDir, CS_SEED: '1' }
})
const page = await app.firstWindow()
const errors = []
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()) })

await page.waitForSelector('.lp-form', { timeout: 20000 })
await page.waitForTimeout(800)
await page.screenshot({ path: path.join(shots, 'v12-30-packaged-login.png') })
const inputs = page.locator('.lp-input input')
await inputs.nth(0).fill('宇彬')
await inputs.nth(1).fill('coursesentry')
await inputs.nth(2).fill('coursesentry')
await page.locator('.lp-submit').click()
await page.waitForSelector('.titlebar', { timeout: 20000 })
await page.waitForTimeout(900)
await page.screenshot({ path: path.join(shots, 'v12-15-packaged-dashboard.png') })
console.log('packaged dashboard')

// 安装版 OCR
const samplePath = path.join(root, 'resources', 'samples', 'notice-sample.png')
const sampleB64 = fs.readFileSync(samplePath).toString('base64')
await page.locator('.nav-item', { hasText: '导入通知' }).first().click()
await page.waitForTimeout(300)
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
await page.waitForTimeout(5500)
await page.screenshot({ path: path.join(shots, 'v12-16-packaged-ocr.png') })
console.log('packaged OCR')
console.log('ERRORS:', errors.length ? errors.slice(0, 10).join('\n') : 'none')
await app.close()

// 迁移检查：不带 CS_DATA_DIR，使用旧安装留下的真实数据
const app2 = await electron.launch({ executablePath: exe, env: { ...process.env } })
const page2 = await app2.firstWindow()
await page2.waitForSelector('.lp-form', { timeout: 20000 })
await page2.waitForTimeout(700)
await page2.screenshot({ path: path.join(shots, 'v12-31-packaged-migration.png') })
const txt = await page2.locator('.lp-title').textContent()
const rows = await page2.locator('.acct-chip').count()
console.log('migrated login title:', txt, 'account chips:', rows)
await app2.close()

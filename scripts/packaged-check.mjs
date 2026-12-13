import { _electron as electron } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'

const root = process.cwd()
const exe = path.join(root, 'release', 'win-unpacked', '课讯哨兵.exe')
const dataDir = path.join(os.tmpdir(), 'coursesentry-packaged')
fs.rmSync(dataDir, { recursive: true, force: true })
fs.mkdirSync(dataDir, { recursive: true })

const app = await electron.launch({
  executablePath: exe,
  env: { ...process.env, CS_DATA_DIR: dataDir, CS_SEED: '1' }
})
const page = await app.firstWindow()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await page.waitForTimeout(1600)

// v1.1：打包版同样先建本机账户
await page.waitForSelector('.lp-form', { timeout: 20000 })
await page.locator('.lp-input input').nth(0).fill('宇彬')
await page.locator('.lp-input input').nth(1).fill('coursesentry')
await page.locator('.lp-input input').nth(2).fill('coursesentry')
await page.locator('.lp-submit').click()
await page.waitForSelector('.titlebar', { timeout: 20000 })
await page.waitForTimeout(1200)

await page.screenshot({ path: path.join(root, 'shots', '15-packaged-dashboard.png') })
console.log('shot 15-packaged-dashboard')

// 打包后 OCR 路径验证
await page.locator('.nav-item', { hasText: '导入通知' }).first().click()
await page.waitForTimeout(400)
const b64 = fs.readFileSync(path.join(root, 'resources', 'samples', 'notice-sample.png')).toString('base64')
await page.evaluate(async ({ b64 }) => {
  const res = await fetch('data:image/png;base64,' + b64)
  const blob = await res.blob()
  const dt = new DataTransfer()
  dt.items.add(new File([blob], 'notice-sample.png', { type: 'image/png' }))
  const el = document.querySelector('.dropzone')
  el.dispatchEvent(new DragEvent('dragover', { bubbles: true, dataTransfer: dt }))
  el.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: dt }))
}, { b64 })

const ok = await page
  .waitForSelector('.ingest-preview', { timeout: 120000 })
  .then(() => true)
  .catch(() => false)
console.log('PACKAGED OCR:', ok ? 'ok' : 'failed')
await page.waitForTimeout(600)
await page.screenshot({ path: path.join(root, 'shots', '16-packaged-ocr.png') })
console.log('ERRORS:', errors.length ? errors.join('\n') : 'none')
await app.close()

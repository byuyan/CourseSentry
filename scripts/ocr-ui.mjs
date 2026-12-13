import { _electron as electron } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'

const root = process.cwd()
const shots = path.join(root, 'shots')
fs.mkdirSync(shots, { recursive: true })

const dataDir = path.join(os.tmpdir(), 'coursesentry-ocr')
fs.rmSync(dataDir, { recursive: true, force: true })
fs.mkdirSync(dataDir, { recursive: true })

const app = await electron.launch({
  args: ['.'],
  cwd: root,
  env: { ...process.env, CS_DATA_DIR: dataDir, CS_SEED: '0' }
})
const page = await app.firstWindow()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))

await page.waitForTimeout(1200)

// v1.1 起有本机账户门禁，先建账户再进主界面
await page.waitForSelector('.lp-form', { timeout: 15000 })
await page.locator('.lp-input input').nth(0).fill('宇彬')
await page.locator('.lp-input input').nth(1).fill('coursesentry')
await page.locator('.lp-input input').nth(2).fill('coursesentry')
await page.locator('.lp-submit').click()
await page.waitForSelector('.titlebar', { timeout: 15000 })
await page.waitForTimeout(900)

await page.locator('.nav-item', { hasText: '导入通知' }).first().click()
await page.waitForTimeout(400)

const png = path.join(root, 'resources', 'samples', 'notice-sample.png')
const b64 = fs.readFileSync(png).toString('base64')

await page.evaluate(async ({ b64 }) => {
  const res = await fetch('data:image/png;base64,' + b64)
  const blob = await res.blob()
  const file = new File([blob], 'notice-sample.png', { type: 'image/png' })
  const dt = new DataTransfer()
  dt.items.add(file)
  const el = document.querySelector('.dropzone')
  el.dispatchEvent(new DragEvent('dragover', { bubbles: true, dataTransfer: dt }))
  el.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: dt }))
}, { b64 })

// 等 OCR 完成，出现识别预览
await page.waitForSelector('.ingest-preview', { timeout: 120000 })
await page.waitForTimeout(2500)
await page.screenshot({ path: path.join(shots, '13-ocr-result.png') })
console.log('shot 13-ocr-result')

const badge = await page.locator('.ingest-preview .badge').allInnerTexts().catch(() => [])
console.log('BADGES:', badge.join(' | '))

await page.getByRole('button', { name: '交给 AI 识别' }).click()
await page.waitForSelector('.review-layout', { timeout: 30000 })
await page.waitForTimeout(4200)
await page.screenshot({ path: path.join(shots, '14-ocr-review.png') })
console.log('shot 14-ocr-review')

console.log('ERRORS:', errors.length ? errors.slice(0, 6).join('\n') : 'none')
await app.close()


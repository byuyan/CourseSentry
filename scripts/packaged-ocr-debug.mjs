import { _electron as electron } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'

const root = process.cwd()
const exe = path.join(root, 'release', 'win-unpacked', '课讯哨兵.exe')
const dataDir = path.join(os.tmpdir(), 'coursesentry-packaged')
fs.rmSync(dataDir, { recursive: true, force: true })
fs.mkdirSync(dataDir, { recursive: true })

const app = await electron.launch({ executablePath: exe, env: { ...process.env, CS_DATA_DIR: dataDir, CS_SEED: '1' } })
app.process().stdout?.on('data', (d) => process.stdout.write('[main] ' + d.toString()))
app.process().stderr?.on('data', (d) => process.stdout.write('[err] ' + d.toString()))
const page = await app.firstWindow()
page.on('pageerror', (e) => console.log('PAGEERROR:', e.message))

await page.waitForTimeout(1500)

// v1.1：打包版同样先建本机账户
await page.waitForSelector('.lp-form', { timeout: 20000 })
await page.locator('.lp-input input').nth(0).fill('宇彬')
await page.locator('.lp-input input').nth(1).fill('coursesentry')
await page.locator('.lp-input input').nth(2).fill('coursesentry')
await page.locator('.lp-submit').click()
await page.waitForSelector('.titlebar', { timeout: 20000 })
await page.waitForTimeout(1200)

await page.screenshot({ path: path.join(root, 'shots', '15-packaged-dashboard.png') })
console.log('shot 15')

await page.locator('.nav-item', { hasText: '导入通知' }).first().click()
await page.waitForTimeout(500)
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

for (let i = 0; i < 10; i++) {
  await page.waitForTimeout(6000)
  const t = await page.locator('body').innerText().catch(() => '')
  console.log('T+' + (i + 1) * 6 + 's', 'preview=', t.includes('OCR 置信度'), 'err=', t.includes('这一步没有成功'))
  if (t.includes('OCR 置信度') || t.includes('这一步没有成功')) break
}
await page.screenshot({ path: path.join(root, 'shots', '16-packaged-ocr.png'), timeout: 60000 })
console.log('shot 16')
await app.close()

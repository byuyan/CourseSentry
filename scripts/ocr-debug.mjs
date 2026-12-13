import { _electron as electron } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'

const root = process.cwd()
const dataDir = path.join(os.tmpdir(), 'coursesentry-ocr')
fs.rmSync(dataDir, { recursive: true, force: true })
fs.mkdirSync(dataDir, { recursive: true })

const app = await electron.launch({
  args: ['.'],
  cwd: root,
  env: { ...process.env, CS_DATA_DIR: dataDir, CS_SEED: '0' }
})
app.process().stdout?.on('data', (d) => process.stdout.write('[main] ' + d.toString()))
app.process().stderr?.on('data', (d) => process.stdout.write('[main:err] ' + d.toString()))

const page = await app.firstWindow()
page.on('pageerror', (e) => console.log('PAGEERROR:', e.message))
page.on('console', (m) => console.log('CONSOLE[' + m.type() + ']:', m.text()))

await page.waitForTimeout(1200)
await page.locator('.nav-item', { hasText: '导入通知' }).first().click()
await page.waitForTimeout(400)

const b64 = fs.readFileSync(path.join(root, 'resources', 'samples', 'notice-sample.png')).toString('base64')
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

for (let i = 0; i < 12; i++) {
  await page.waitForTimeout(5000)
  const t = await page.locator('body').innerText()
  console.log('T+' + (i + 1) * 5 + 's preview=', t.includes('OCR 置信度'), 'reading=', t.includes('正在读取并识别'))
  if (t.includes('OCR 置信度') || t.includes('这一步没有成功')) break
}
await page.screenshot({ path: path.join(root, 'shots', 'debug-ocr.png') })
await app.close()

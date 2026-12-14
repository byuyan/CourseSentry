import { chromium } from 'playwright-core'
import path from 'node:path'

const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe' })
const page = await browser.newPage({ viewport: { width: 1600, height: 1200 }, deviceScaleFactor: 2 })
await page.goto('file:///' + path.resolve('docs/diagrams.html').replace(/\\/g, '/'))
await page.waitForTimeout(500)
for (const [id, file] of [['functions', '图-功能结构.png'], ['ai', '图-AI流程.png'], ['screens', '图-界面导航.png']]) {
  const el = page.locator('#' + id)
  await el.screenshot({ path: path.join('docs', file) })
  console.log('shot', id)
}
await browser.close()

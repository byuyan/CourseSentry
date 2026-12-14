import { _electron as electron } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'

const root = process.cwd()
const dataDir = path.join(os.tmpdir(), 'coursesentry-v12-neterr')
fs.rmSync(dataDir, { recursive: true, force: true })
fs.mkdirSync(dataDir, { recursive: true })

const app = await electron.launch({ args: ['.'], cwd: root, env: { ...process.env, CS_DATA_DIR: dataDir, CS_SEED: '1' } })
const page = await app.firstWindow()
const errors = []
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()) })

await page.waitForSelector('.lp-form', { timeout: 15000 })
const inputs = page.locator('.lp-input input')
await inputs.nth(0).fill('网络异常测试')
await inputs.nth(1).fill('coursesentry')
await inputs.nth(2).fill('coursesentry')
await page.locator('.lp-submit').click()
await page.waitForSelector('.titlebar', { timeout: 15000 })

await page.locator('.nav-item', { hasText: '设置' }).first().click()
await page.waitForTimeout(500)
await page.getByPlaceholder('https://api.openai.com/v1').fill('http://127.0.0.1:9/v1')
await page.getByPlaceholder('gpt-4o-mini').fill('gpt-4o-mini')
await page.getByPlaceholder('sk-...').fill('sk-test-not-real')
await page.getByRole('button', { name: '保存设置' }).click()
await page.waitForTimeout(800)
const demoToggle = page.locator('.switch').first()
if (await demoToggle.count()) {
  const on = await demoToggle.getAttribute('data-on')
  if (on === 'true') await demoToggle.click()
}
await page.getByRole('button', { name: '测试连接' }).click()
await page.waitForTimeout(1500)
await page.screenshot({ path: path.join('shots', 'v12-32-network-error.png') })
const bodyText = await page.getByRole('main').innerText()
const lines = bodyText.split('\n').filter((x) => /失败|连接|错误|重试|超时|ECONN|fetch/.test(x))
console.log('error lines:', lines.slice(0, 6).join(' | '))
console.log('ERRORS:', errors.length ? errors.slice(0, 8).join('\n') : 'none')
await app.close()

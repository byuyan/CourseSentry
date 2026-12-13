import { _electron as electron } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'

const root = process.cwd()
const dataDir = path.join(os.tmpdir(), 'coursesentry-name-check')
fs.rmSync(dataDir, { recursive: true, force: true })
fs.mkdirSync(dataDir, { recursive: true })

const app = await electron.launch({ args: ['.'], cwd: root, env: { ...process.env, CS_DATA_DIR: dataDir } })
const page = await app.firstWindow()
await page.waitForSelector('.lp-form', { timeout: 20000 })

await page.locator('.lp-input input').nth(0).fill('林小满')
await page.locator('.lp-input input').nth(1).fill('test1234')
await page.locator('.lp-input input').nth(2).fill('test1234')
await page.locator('.lp-submit').click()
await page.waitForSelector('.titlebar', { timeout: 20000 })
await page.waitForTimeout(800)

await page.evaluate(() => window.api.auth.logout())
await page.waitForTimeout(400)
await page.reload()
await page.waitForSelector('.lp-form', { timeout: 10000 })
await page.waitForTimeout(500)

const title = await page.locator('.lp-title').innerText()
const cardName = await page.locator('.lp-user-name, .lv-user-name').first().innerText().catch(() => '')
const shot = path.join(root, 'shots', '25-login-dynamic.png')
await page.screenshot({ path: shot })
console.log(JSON.stringify({ title, cardName, shot }, null, 2))
await app.close()

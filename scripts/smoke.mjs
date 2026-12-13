import { _electron as electron } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'

const root = process.cwd()
const dataDir = path.join(os.tmpdir(), 'coursesentry-smoke')
fs.rmSync(dataDir, { recursive: true, force: true })
fs.mkdirSync(dataDir, { recursive: true })

const shots = path.join(root, 'shots')
fs.mkdirSync(shots, { recursive: true })

const app = await electron.launch({
  args: ['.'],
  cwd: root,
  env: { ...process.env, CS_DATA_DIR: dataDir, CS_SEED: '1' }
})

const page = await app.firstWindow()
const logs = []
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`))
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`))

await page.waitForTimeout(2500)
await page.screenshot({ path: path.join(shots, 'smoke-dashboard.png') })

const title = await page.title()
const bodyText = await page.evaluate(() => document.body.innerText.slice(0, 400))

console.log('TITLE:', title)
console.log('TEXT:', bodyText.replace(/\n/g, ' | '))
console.log('LOGS:', logs.slice(0, 20).join('\n'))
await app.close()

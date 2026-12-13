import { _electron as electron } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'

const root = process.cwd()
const dataDir = path.join(os.tmpdir(), 'coursesentry-v11-check')
fs.rmSync(dataDir, { recursive: true, force: true })
fs.mkdirSync(dataDir, { recursive: true })

const results = {}
const launch = () =>
  electron.launch({ args: ['.'], cwd: root, env: { ...process.env, CS_DATA_DIR: dataDir, CS_SEED: '1' } })

let app = await launch()
let page = await app.firstWindow()
await page.waitForTimeout(1600)
await page.waitForSelector('.lp-form', { timeout: 20000 })

results.gateBeforeLogin = await page.evaluate(async () => {
  try {
    await window.api.tasks.list()
    return 'ALLOWED（不符合预期）'
  } catch (e) {
    return e.message
  }
})

await page.locator('.lp-input input').nth(0).fill('宇彬')
await page.locator('.lp-input input').nth(1).fill('coursesentry')
await page.locator('.lp-input input').nth(2).fill('coursesentry')
await page.locator('.lp-submit').click()
await page.waitForSelector('.titlebar', { timeout: 20000 })
await page.waitForTimeout(1000)

results.stateAfterSetup = await page.evaluate(() => window.api.auth.state())
results.adminSnapshot = await page.evaluate(async () => {
  const s = await window.api.admin.snapshot()
  const keys = Object.keys(s.counts)
  return {
    tables: keys.length,
    rowSum: keys.reduce((n, k) => n + s.counts[k], 0),
    dbBytes: s.file?.size || 0,
    notices: (s.notices || []).length,
    auditSample: (s.audit || []).length,
    runsSample: (s.runs || []).length
  }
})

// 关闭启动登录后，重启应直接进主界面
await page.evaluate(() => window.api.auth.update({ lockEnabled: false }))
await page.waitForTimeout(300)
await app.close()

app = await launch()
page = await app.firstWindow()
await page.waitForTimeout(2000)
results.autoSignIn = {
  loginPage: (await page.locator('.lp-form').count()) > 0,
  titlebar: (await page.locator('.titlebar').count()) > 0,
  state: await page.evaluate(() => window.api.auth.state())
}

// 恢复登录要求，退出后测错误密码与锁定
await page.evaluate(() => window.api.auth.update({ lockEnabled: true }))
await page.waitForTimeout(300)
await page.evaluate(() => window.api.auth.logout())
await page.waitForTimeout(400)
await page.reload()
await page.waitForSelector('.lp-form', { timeout: 10000 })
const wrong = []
for (let i = 0; i < 5; i++) {
  wrong.push(
    await page.evaluate(async () => {
      try {
        await window.api.auth.login('not-the-password')
        return 'ALLOWED（不符合预期）'
      } catch (e) {
        return e.message
      }
    })
  )
}
results.wrongPassword = wrong
results.lockedOutThenCorrect = await page.evaluate(async () => {
  try {
    await window.api.auth.login('coursesentry')
    return 'ALLOWED（锁未生效）'
  } catch (e) {
    return e.message
  }
})

await app.close()
console.log(JSON.stringify(results, null, 2))

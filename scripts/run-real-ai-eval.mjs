/**
 * 用真实的 Kimi Key 在隔离数据目录里跑一次 20 条「固定规则 vs 当前模型」对照评测。
 *
 * 做法：把用户真实数据目录里的 settings.json（Key 是 Windows DPAPI 加密串）复制到临时目录，
 * 用安装版 exe + CS_DATA_DIR 指向临时目录启动；真实数据目录和真实账户不被修改。
 * 结果写 docs/_real-eval-result.json，截图写 shots/v14-01-ai-eval-real.png。
 */
import { _electron as electron } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'

const root = process.cwd()
const shots = path.join(root, 'shots')
const docs = path.join(root, 'docs')
const realDir = path.join(process.env.APPDATA, 'CourseSentryData')
const dataDir = path.join(os.tmpdir(), 'coursesentry-real-eval')
const exe = 'D:\\2tool\\coursesentry\\课讯哨兵.exe'

fs.rmSync(dataDir, { recursive: true, force: true })
// 整个数据目录拷一份到临时目录（单独拷 settings+Local State 解不开，整目录可以），
// 再删掉副本里的账户和数据库，让它像一个全新账户，但沿用同一份加密 Key。
fs.cpSync(realDir, dataDir, { recursive: true })
for (const f of ['accounts.json', 'auth.json', 'coursesentry.db']) {
  fs.rmSync(path.join(dataDir, f), { force: true })
}

const app = await electron.launch({
  executablePath: exe,
  env: { ...process.env, CS_DATA_DIR: dataDir }
})

try {
  const page = await app.firstWindow()
  const errors = []
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()) })

  await page.waitForSelector('.lp-form', { timeout: 30000 })
  const inputs = page.locator('.lp-input input')
  await inputs.nth(0).fill('评测')
  await inputs.nth(1).fill('evaltest123')
  await inputs.nth(2).fill('evaltest123')
  await page.locator('.lp-submit').click()
  await page.waitForSelector('.titlebar', { timeout: 30000 })
  await page.waitForTimeout(1000)

  await page.locator('.nav-item').filter({ hasText: '设置' }).click()
  await page.locator('.eval-card').waitFor({ timeout: 20000 })
  await page.locator('.eval-card').scrollIntoViewIfNeeded()

  const settings = await page.evaluate(() => window.api.settings.get())
  console.log('SETTINGS', JSON.stringify({ baseUrl: settings.baseUrl, model: settings.model, hasKey: settings.hasKey, keyHint: settings.keyHint }))
  if (!settings.hasKey) throw new Error('隔离目录里 hasKey=false，DPAPI 解密不可用，停止')

  const test = await page.evaluate(() => window.api.settings.test())
  console.log('CONNECT', JSON.stringify(test))
  if (!test.ok) throw new Error('真实接口连接失败：' + test.message)

  const t0 = Date.now()
  const timer = setInterval(() => {
    const s = Math.round((Date.now() - t0) / 1000)
    console.log(`... running ${s}s`)
  }, 60000)
  timer.unref?.()

  await page.getByRole('button', { name: '运行 20 条对照评测' }).click()
  const timeout = 55 * 60 * 1000
  const outcome = await Promise.race([
    page.waitForSelector('.eval-card .eval-report', { timeout }).then(() => 'report'),
    page.waitForSelector('.eval-card .warn-strip.is-danger', { timeout }).then(() => 'error')
  ])
  clearInterval(timer)
  await page.waitForTimeout(800)
  console.log('OUTCOME', outcome, 'elapsed', Math.round((Date.now() - t0) / 1000) + 's')

  if (outcome === 'report') {
    const summary = await page.locator('.eval-summary').innerText()
    const footnote = await page.locator('.eval-footnote').innerText()
    const metrics = await page.locator('.eval-metric').evaluateAll((els) =>
      els.map((el) => {
        const spans = el.querySelectorAll('.eval-metric-values b, .eval-metric-values em')
        return {
          label: el.querySelector('span')?.textContent || '',
          baseline: spans[0]?.textContent || '',
          ai: spans[1]?.textContent || ''
        }
      })
    )
    const rows = await page.locator('.eval-table tbody tr').evaluateAll((trs) =>
      trs.map((tr) => {
        const tds = [...tr.querySelectorAll('td')].map((td) => td.textContent || '')
        return { index: tds[0], label: tds[1], baseline: tds[2], ai: tds[3], verdict: tds[4], error: tr.getAttribute('title') || '' }
      })
    )
    const failed = rows.filter((r) => r.ai === '失败')
    const result = { ranAt: new Date().toISOString(), outcome, elapsedSec: Math.round((Date.now() - t0) / 1000), settings: { baseUrl: settings.baseUrl, model: settings.model }, summary, footnote, metrics, rows, failedCount: failed.length, failed, errors }
    fs.writeFileSync(path.join(docs, '_real-eval-result.json'), JSON.stringify(result, null, 2), 'utf8')
    await page.locator('.eval-card').screenshot({ path: path.join(shots, 'v14-01-ai-eval-real.png') })
    await page.locator('.eval-summary').screenshot({ path: path.join(shots, 'v14-02-ai-eval-real-summary.png') })
    console.log('SUMMARY', JSON.stringify(summary))
    console.log('FOOTNOTE', JSON.stringify(footnote))
    console.log('FAILED', failed.length)
    console.log('ERRORS', JSON.stringify(errors))
  } else {
    const warn = await page.locator('.eval-card .warn-strip.is-danger').innerText()
    console.log('WARN', JSON.stringify(warn))
    await page.locator('.eval-card').screenshot({ path: path.join(shots, 'v14-ai-eval-real-error.png') })
  }
} finally {
  await app.close()
}
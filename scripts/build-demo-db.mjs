import { _electron as electron } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'

const root = process.cwd()
const temp = path.join(os.tmpdir(), 'coursesentry-demo-build')
fs.rmSync(temp, { recursive: true, force: true })
fs.mkdirSync(temp, { recursive: true })

const app = await electron.launch({
  args: ['.'],
  cwd: root,
  env: { ...process.env, CS_DATA_DIR: temp, CS_SEED: '1' }
})
await app.firstWindow()
await new Promise((r) => setTimeout(r, 2500))
await app.close()

const source = path.join(temp, 'coursesentry.db')
if (!fs.existsSync(source)) throw new Error('没有生成 demo 数据库：' + source)
fs.copyFileSync(source, path.join(root, 'resources', 'demo.db'))
const { Database } = await import('sql.js')
const initSqlJs = (await import('sql.js')).default
const wasm = path.join(root, 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm')
const SQL = await initSqlJs({ locateFile: () => wasm })
const db = new SQL.Database(new Uint8Array(fs.readFileSync(path.join(root, 'resources', 'demo.db'))))
const rows = db.exec("SELECT title, ai_effort_min, ai_steps FROM tasks WHERE ai_steps != '[]'")
console.log(JSON.stringify(rows, null, 2).slice(0, 1200))
db.close()

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import initSqlJs, { Database } from 'sql.js'
import { computeConflicts, ConflictPair } from './logic'
import { fmt } from './timeparse'

export interface SourceRow {
  id: string
  kind: string
  file_name: string
  file_path: string
  sha256: string
  size: number
  created_at: string
}

export interface NoticeRow {
  id: string
  source_id: string
  course: string
  title: string
  raw_text: string
  posted_at: string
  status: string
  is_demo: number
  created_at: string
  updated_at: string
}

export interface ItemRow {
  id: string
  notice_id: string
  run_id: string
  kind: string
  title: string
  course: string
  due_text: string
  due_at: string | null
  precision: string
  location: string
  evidence: string
  confidence: number
  confidence_factors: string
  ai_steps: string
  ai_effort_min: number
  ai_next_action: string
  status: string
  created_at: string
}

export interface TaskRow {
  id: string
  notice_id: string
  item_id: string
  title: string
  course: string
  due_at: string | null
  due_text: string
  location: string
  ai_steps: string
  ai_effort_min: number
  ai_next_action: string
  status: string
  priority: number
  remind_at: string | null
  done_at: string | null
  created_at: string
  updated_at: string
  is_demo: number
  source_kind?: string
  conflict_ids?: string[]
  conflict_label?: string
}

const SCHEMA = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS sources (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  file_name TEXT,
  file_path TEXT,
  sha256 TEXT,
  size INTEGER DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notices (
  id TEXT PRIMARY KEY,
  source_id TEXT,
  course TEXT DEFAULT '',
  title TEXT DEFAULT '',
  raw_text TEXT NOT NULL,
  posted_at TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  is_demo INTEGER DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notice_versions (
  id TEXT PRIMARY KEY,
  notice_id TEXT NOT NULL,
  version_no INTEGER NOT NULL,
  raw_text TEXT NOT NULL,
  summary TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS extracted_items (
  id TEXT PRIMARY KEY,
  notice_id TEXT NOT NULL,
  run_id TEXT,
  kind TEXT DEFAULT '作业',
  title TEXT DEFAULT '',
  course TEXT DEFAULT '',
  due_text TEXT DEFAULT '',
  due_at TEXT,
  precision TEXT DEFAULT 'none',
  location TEXT DEFAULT '',
  evidence TEXT DEFAULT '',
  confidence REAL DEFAULT 0,
  confidence_factors TEXT DEFAULT '',
  ai_steps TEXT DEFAULT '[]',
  ai_effort_min INTEGER DEFAULT 0,
  ai_next_action TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  notice_id TEXT,
  item_id TEXT,
  title TEXT NOT NULL,
  course TEXT DEFAULT '',
  due_at TEXT,
  due_text TEXT DEFAULT '',
  location TEXT DEFAULT '',
  ai_steps TEXT DEFAULT '[]',
  ai_effort_min INTEGER DEFAULT 0,
  ai_next_action TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'todo',
  priority INTEGER DEFAULT 1,
  remind_at TEXT,
  done_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  is_demo INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  entity TEXT NOT NULL,
  entity_id TEXT,
  action TEXT NOT NULL,
  detail TEXT,
  actor TEXT DEFAULT 'user',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_runs (
  id TEXT PRIMARY KEY,
  notice_id TEXT,
  provider TEXT,
  model TEXT,
  mode TEXT,
  prompt_version TEXT,
  input_chars INTEGER DEFAULT 0,
  output_json TEXT,
  status TEXT,
  error TEXT,
  latency_ms INTEGER DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(due_at);
CREATE INDEX IF NOT EXISTS idx_notices_status ON notices(status);
`

function uid(): string {
  return crypto.randomUUID().replace(/-/g, '').slice(0, 16)
}

function now(): string {
  return fmt(new Date())
}

function sha256(buf: Buffer | string): string {
  return crypto.createHash('sha256').update(buf).digest('hex').slice(0, 32)
}

export class Store {
  private db!: Database
  private file!: string
  private saveTimer: NodeJS.Timeout | null = null
  private SQL: any

  private async loadSql(): Promise<void> {
    if (this.SQL) return
    const candidates = [
      path.join(process.resourcesPath || '', 'app.asar.unpacked/node_modules/sql.js/dist/sql-wasm.wasm'),
      path.join(path.dirname(process.execPath), 'resources/app.asar.unpacked/node_modules/sql.js/dist/sql-wasm.wasm'),
      path.join(process.cwd(), 'node_modules/sql.js/dist/sql-wasm.wasm'),
      path.join(__dirname, '../../node_modules/sql.js/dist/sql-wasm.wasm')
    ]
    const wasmPath = candidates.find((p) => p && fs.existsSync(p))
    this.SQL = await initSqlJs(wasmPath ? { locateFile: () => wasmPath } : {})
  }

  async init(userDataDir: string): Promise<void> {
    await this.loadSql()
    await this.openAccount(userDataDir)
  }

  /** 换账户时重开数据库；每个账户的数据目录完全分开。 */
  async switchAccount(userDataDir: string): Promise<void> {
    await this.openAccount(userDataDir)
  }

  private async openAccount(userDataDir: string): Promise<void> {
    if (this.db) {
      if (this.saveTimer) clearTimeout(this.saveTimer)
      this.saveTimer = null
      this.persistNow()
      this.db.close()
    }
    fs.mkdirSync(userDataDir, { recursive: true })
    this.file = path.join(userDataDir, 'coursesentry.db')

    // 新账户首次进入复制一份演示库；老账户如果库还在，就尊重用户自己的数据。
    const demo = [
      path.join(process.resourcesPath || '', 'demo.db'),
      path.join(process.cwd(), 'resources', 'demo.db'),
      path.join(__dirname, '../../resources', 'demo.db')
    ].find((p) => p && fs.existsSync(p))
    const existed = fs.existsSync(this.file)
    if (!existed && demo) fs.copyFileSync(demo, this.file)

    if (fs.existsSync(this.file)) {
      const buf = fs.readFileSync(this.file)
      this.db = new this.SQL.Database(new Uint8Array(buf))
    } else {
      this.db = new this.SQL.Database()
    }
    this.db.exec(SCHEMA)
    this.ensureColumns()
    if (!existed && !demo) this.seedDemo(false)
    this.persistNow()
  }

  /** 老数据库平滑升级：只加列，不丢数据。 */
  private ensureColumns(): void {
    const cols = (table: string): string[] =>
      this.all<{ name: string }>(`PRAGMA table_info(${table})`).map((c) => c.name)
    const add = (table: string, column: string, definition: string): void => {
      if (!cols(table).includes(column)) {
        this.db.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
      }
    }
    for (const table of ['extracted_items', 'tasks']) {
      add(table, 'ai_steps', "TEXT DEFAULT '[]'")
      add(table, 'ai_effort_min', 'INTEGER DEFAULT 0')
      add(table, 'ai_next_action', "TEXT DEFAULT ''")
    }
  }

  private schedulePersist(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => this.persistNow(), 120)
  }

  persistNow(): void {
    if (!this.db) return
    const data = Buffer.from(this.db.export())
    const tmp = `${this.file}.tmp`
    fs.writeFileSync(tmp, data)
    fs.renameSync(tmp, this.file)
  }

  currentFile(): string {
    return this.file
  }

  private all<T = any>(sql: string, params: any[] = []): T[] {
    const stmt = this.db.prepare(sql)
    try {
      stmt.bind(params)
      const rows: T[] = []
      while (stmt.step()) rows.push(stmt.getAsObject() as T)
      return rows
    } finally {
      stmt.free()
    }
  }

  private one<T = any>(sql: string, params: any[] = []): T | null {
    const rows = this.all<T>(sql, params)
    return rows.length ? rows[0] : null
  }

  private exec(sql: string, params: any[] = []): void {
    this.db.run(sql, params)
    this.schedulePersist()
  }

  audit(entity: string, entityId: string, action: string, detail: any): void {
    this.exec(
      `INSERT INTO audit_logs (id, entity, entity_id, action, detail, actor, created_at) VALUES (?,?,?,?,?,?,?)`,
      [uid(), entity, entityId, action, typeof detail === 'string' ? detail : JSON.stringify(detail), 'user', now()]
    )
  }

  // ---------- sources & notices ----------

  createSource(input: {
    kind: string
    fileName?: string
    filePath?: string
    content?: string
    size?: number
  }): SourceRow {
    const row: SourceRow = {
      id: uid(),
      kind: input.kind,
      file_name: input.fileName || '',
      file_path: input.filePath || '',
      sha256: sha256(input.content || input.filePath || ''),
      size: input.size || 0,
      created_at: now()
    }
    this.exec(
      `INSERT INTO sources (id, kind, file_name, file_path, sha256, size, created_at) VALUES (?,?,?,?,?,?,?)`,
      [row.id, row.kind, row.file_name, row.file_path, row.sha256, row.size, row.created_at]
    )
    return row
  }

  createNotice(input: {
    sourceId: string
    course?: string
    title?: string
    rawText: string
    postedAt?: string
    isDemo?: boolean
  }): NoticeRow {
    const t = now()
    const row: NoticeRow = {
      id: uid(),
      source_id: input.sourceId,
      course: input.course || '',
      title: input.title || '',
      raw_text: input.rawText,
      posted_at: input.postedAt || t,
      status: 'pending',
      is_demo: input.isDemo ? 1 : 0,
      created_at: t,
      updated_at: t
    }
    this.exec(
      `INSERT INTO notices (id, source_id, course, title, raw_text, posted_at, status, is_demo, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [row.id, row.source_id, row.course, row.title, row.raw_text, row.posted_at, row.status, row.is_demo, row.created_at, row.updated_at]
    )
    this.exec(
      `INSERT INTO notice_versions (id, notice_id, version_no, raw_text, summary, created_at) VALUES (?,?,?,?,?,?)`,
      [uid(), row.id, 1, row.raw_text, '首次导入', t]
    )
    return row
  }

  getNotice(id: string): any {
    const notice = this.one<NoticeRow>(`SELECT * FROM notices WHERE id = ?`, [id])
    if (!notice) return null
    return {
      notice,
      source: this.one(`SELECT * FROM sources WHERE id = ?`, [notice.source_id]),
      versions: this.all(`SELECT * FROM notice_versions WHERE notice_id = ? ORDER BY version_no ASC`, [id]),
      items: this.all<ItemRow>(`SELECT * FROM extracted_items WHERE notice_id = ? ORDER BY created_at ASC`, [id]),
      tasks: this.all<TaskRow>(`SELECT * FROM tasks WHERE notice_id = ?`, [id]),
      runs: this.all(`SELECT * FROM ai_runs WHERE notice_id = ? ORDER BY created_at DESC`, [id]),
      audit: this.all(
        `SELECT * FROM audit_logs WHERE entity = 'notice' AND entity_id = ? ORDER BY created_at ASC`,
        [id]
      )
    }
  }

  setNoticeMeta(id: string, patch: { course?: string; title?: string; status?: string; postedAt?: string }): void {
    const fields: string[] = []
    const params: any[] = []
    if (patch.course !== undefined) { fields.push('course = ?'); params.push(patch.course) }
    if (patch.title !== undefined) { fields.push('title = ?'); params.push(patch.title) }
    if (patch.status !== undefined) { fields.push('status = ?'); params.push(patch.status) }
    if (patch.postedAt !== undefined) { fields.push('posted_at = ?'); params.push(patch.postedAt) }
    fields.push('updated_at = ?'); params.push(now())
    params.push(id)
    this.exec(`UPDATE notices SET ${fields.join(', ')} WHERE id = ?`, params)
  }

  replaceNoticeText(id: string, newText: string, summary: string): void {
    const notice = this.one<NoticeRow>(`SELECT * FROM notices WHERE id = ?`, [id])
    if (!notice) return
    const last = this.one<{ v: number }>(`SELECT MAX(version_no) AS v FROM notice_versions WHERE notice_id = ?`, [id])
    const nextNo = (last?.v || 1) + 1
    this.exec(`UPDATE notices SET raw_text = ?, updated_at = ? WHERE id = ?`, [newText, now(), id])
    this.exec(
      `INSERT INTO notice_versions (id, notice_id, version_no, raw_text, summary, created_at) VALUES (?,?,?,?,?,?)`,
      [uid(), id, nextNo, newText, summary, now()]
    )
    this.audit('notice', id, 'revise', { summary, version: nextNo })
  }

  listNotices(limit = 30): any[] {
    return this.all(
      `SELECT n.*, s.kind AS source_kind,
        (SELECT COUNT(*) FROM tasks t WHERE t.notice_id = n.id) AS task_count
       FROM notices n LEFT JOIN sources s ON s.id = n.source_id
       WHERE n.status != 'ignored'
       ORDER BY n.created_at DESC LIMIT ?`,
      [limit]
    )
  }

  listConfirmedNotices(): any[] {
    return this.all(
      `SELECT n.*, (SELECT MIN(t.due_at) FROM tasks t WHERE t.notice_id = n.id) AS due_at
       FROM notices n WHERE n.status = 'confirmed' ORDER BY n.created_at DESC`
    )
  }

  // ---------- items ----------

  createItems(noticeId: string, runId: string, items: any[]): ItemRow[] {
    const created: ItemRow[] = []
    for (const it of items) {
      const row: ItemRow = {
        id: uid(),
        notice_id: noticeId,
        run_id: runId,
        kind: it.kind || '作业',
        title: it.title || '',
        course: it.course || '',
        due_text: it.due_text || '',
        due_at: it.due_at || null,
        precision: it.precision || 'none',
        location: it.location || '',
        evidence: it.evidence || '',
        confidence: it.confidence ?? 0,
        confidence_factors: JSON.stringify(it.factors || []),
        ai_steps: typeof it.ai_steps === 'string' ? it.ai_steps : JSON.stringify(it.steps || []),
        ai_effort_min: Number(it.ai_effort_min ?? it.effort_min ?? 0) || 0,
        ai_next_action: it.ai_next_action || it.next_action || '',
        status: 'pending',
        created_at: now()
      }
      this.exec(
        `INSERT INTO extracted_items (id, notice_id, run_id, kind, title, course, due_text, due_at, precision, location, evidence, confidence, confidence_factors, ai_steps, ai_effort_min, ai_next_action, status, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [row.id, row.notice_id, row.run_id, row.kind, row.title, row.course, row.due_text, row.due_at,
          row.precision, row.location, row.evidence, row.confidence, row.confidence_factors,
          row.ai_steps, row.ai_effort_min, row.ai_next_action, row.status, row.created_at]
      )
      created.push(row)
    }
    return created
  }

  updateItem(id: string, patch: any): void {
    const fields: string[] = []
    const params: any[] = []
    for (const key of ['title', 'course', 'kind', 'due_text', 'due_at', 'precision', 'location', 'evidence', 'status', 'confidence', 'ai_steps', 'ai_effort_min', 'ai_next_action']) {
      if (patch[key] !== undefined) { fields.push(`${key} = ?`); params.push(patch[key]) }
    }
    if (!fields.length) return
    params.push(id)
    this.exec(`UPDATE extracted_items SET ${fields.join(', ')} WHERE id = ?`, params)
  }

  /** 确认一条通知：勾选的提取项变成任务；如果是改期，则更新原来的任务而不是新建 */
  confirmNotice(noticeId: string, itemIds: string[], mode: 'new' | 'update' | 'duplicate', targetTaskId?: string): { created: number; updated: number } {
    const items = this.all<ItemRow>(`SELECT * FROM extracted_items WHERE notice_id = ?`, [noticeId])
    const selected = items.filter((i) => itemIds.includes(i.id))
    let created = 0
    let updated = 0

    if (mode === 'duplicate') {
      this.exec(`UPDATE extracted_items SET status = 'merged' WHERE notice_id = ?`, [noticeId])
      this.setNoticeMeta(noticeId, { status: 'merged' })
      this.audit('notice', noticeId, 'merge_duplicate', { into: targetTaskId })
      return { created: 0, updated: 0 }
    }

    if (mode === 'update' && targetTaskId) {
      const task = this.one<TaskRow>(`SELECT * FROM tasks WHERE id = ?`, [targetTaskId])
      const first = selected[0]
      if (task && first) {
        const before = { due_at: task.due_at, title: task.title }
        this.exec(
          `UPDATE tasks SET title = ?, due_at = ?, due_text = ?, location = ?, ai_steps = ?, ai_effort_min = ?, ai_next_action = ?, updated_at = ? WHERE id = ?`,
          [first.title || task.title, first.due_at, first.due_text, first.location || task.location,
            first.ai_steps || '[]', first.ai_effort_min || 0, first.ai_next_action || '', now(), task.id]
        )
        this.replaceNoticeText(noticeId, this.one<NoticeRow>(`SELECT * FROM notices WHERE id = ?`, [noticeId])!.raw_text,
          `改期：${before.due_at || '原时间'} → ${first.due_at || '新时间'}`)
        this.audit('task', task.id, 'reschedule', { before, after: { due_at: first.due_at, title: first.title }, fromNotice: noticeId })
        updated = 1
      }
      this.exec(`UPDATE extracted_items SET status = 'confirmed' WHERE notice_id = ? AND id IN (${itemIds.map(() => '?').join(',') || "''"})`, itemIds)
      this.setNoticeMeta(noticeId, { status: 'confirmed' })
      return { created: 0, updated }
    }

    for (const it of selected) {
      const priority = /考试|闭卷|开卷/.test(it.kind + it.title) ? 2 : 1
      this.exec(
        `INSERT INTO tasks (id, notice_id, item_id, title, course, due_at, due_text, location, ai_steps, ai_effort_min, ai_next_action, status, priority, remind_at, created_at, updated_at, is_demo)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0)`,
        [uid(), noticeId, it.id, it.title || '未命名任务', it.course || '', it.due_at, it.due_text, it.location,
          it.ai_steps || '[]', it.ai_effort_min || 0, it.ai_next_action || '',
          'todo', priority, null, now(), now()]
      )
      created++
      this.audit('task', noticeId, 'create', { title: it.title, due_at: it.due_at })
    }
    this.exec(
      `UPDATE extracted_items SET status = 'confirmed' WHERE notice_id = ? AND id IN (${itemIds.map(() => '?').join(',') || "''"})`,
      itemIds
    )
    this.exec(`UPDATE extracted_items SET status = 'ignored' WHERE notice_id = ? AND status = 'pending'`, [noticeId])
    this.setNoticeMeta(noticeId, { status: 'confirmed' })
    this.audit('notice', noticeId, 'confirm', { count: created })
    return { created, updated }
  }

  // ---------- tasks ----------

  listTasks(): { tasks: TaskRow[]; conflicts: ConflictPair[] } {
    const tasks = this.all<TaskRow>(
      `SELECT t.*, s.kind AS source_kind FROM tasks t
       LEFT JOIN notices n ON n.id = t.notice_id
       LEFT JOIN sources s ON s.id = n.source_id
       ORDER BY (t.due_at IS NULL), t.due_at ASC, t.created_at DESC`
    )
    const { pairs, ids } = computeConflicts(tasks)
    const labelById = new Map<string, string>()
    for (const p of pairs) {
      labelById.set(p.a, `与「${tasks.find((t) => t.id === p.b)?.title || '另一项'}」${p.label}`)
      labelById.set(p.b, `与「${tasks.find((t) => t.id === p.a)?.title || '另一项'}」${p.label}`)
    }
    for (const t of tasks) {
      if (ids.has(t.id)) {
        t.conflict_ids = pairs.filter((p) => p.a === t.id || p.b === t.id).map((p) => (p.a === t.id ? p.b : p.a))
        t.conflict_label = labelById.get(t.id)
      }
    }
    return { tasks, conflicts: pairs }
  }

  updateTask(id: string, patch: any): void {
    const before = this.one<TaskRow>(`SELECT * FROM tasks WHERE id = ?`, [id])
    const fields: string[] = []
    const params: any[] = []
    for (const key of ['title', 'course', 'due_at', 'due_text', 'location', 'status', 'priority', 'remind_at', 'ai_steps', 'ai_effort_min', 'ai_next_action']) {
      if (patch[key] !== undefined) { fields.push(`${key} = ?`); params.push(patch[key]) }
    }
    if (patch.status === 'done') { fields.push('done_at = ?'); params.push(now()) }
    if (patch.status === 'todo') { fields.push('done_at = ?'); params.push(null) }
    if (!fields.length) return
    fields.push('updated_at = ?'); params.push(now())
    params.push(id)
    this.exec(`UPDATE tasks SET ${fields.join(', ')} WHERE id = ?`, params)
    this.audit('task', id, 'update', { before, after: patch })
  }

  deleteTask(id: string): void {
    const before = this.one<TaskRow>(`SELECT * FROM tasks WHERE id = ?`, [id])
    this.exec(`DELETE FROM tasks WHERE id = ?`, [id])
    this.audit('task', id, 'delete', { before })
  }

  /** 撤销删除：从审计日志里拿回删除前的整行，重新插进 tasks。 */
  restoreTask(id: string): TaskRow | null {
    const existing = this.one<TaskRow>(`SELECT * FROM tasks WHERE id = ?`, [id])
    if (existing) return existing
    const log = this.one<{ detail: string }>(
      `SELECT detail FROM audit_logs WHERE entity = 'task' AND entity_id = ? AND action = 'delete' ORDER BY created_at DESC LIMIT 1`,
      [id]
    )
    if (!log?.detail) return null
    let before: TaskRow | null = null
    try {
      before = JSON.parse(log.detail).before as TaskRow
    } catch {
      before = null
    }
    if (!before?.id) return null
    this.exec(
      `INSERT INTO tasks (id, notice_id, item_id, title, course, due_at, due_text, location, ai_steps, ai_effort_min, ai_next_action, status, priority, remind_at, done_at, created_at, updated_at, is_demo)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [before.id, before.notice_id, before.item_id, before.title, before.course, before.due_at, before.due_text,
        before.location, before.ai_steps || '[]', before.ai_effort_min || 0, before.ai_next_action || '',
        before.status, before.priority, before.remind_at, before.done_at, before.created_at,
        before.updated_at, before.is_demo]
    )
    this.audit('task', id, 'restore', { title: before.title })
    return this.one<TaskRow>(`SELECT * FROM tasks WHERE id = ?`, [id])
  }

  toggleTask(id: string): TaskRow | null {
    const t = this.one<TaskRow>(`SELECT * FROM tasks WHERE id = ?`, [id])
    if (!t) return null
    const done = t.status !== 'done'
    this.exec(`UPDATE tasks SET status = ?, done_at = ?, updated_at = ? WHERE id = ?`,
      [done ? 'done' : 'todo', done ? now() : null, now(), id])
    this.audit('task', id, done ? 'complete' : 'reopen', { title: t.title })
    return this.one<TaskRow>(`SELECT * FROM tasks WHERE id = ?`, [id])
  }

  // ---------- stats ----------

  weekStats(): any {
    const tasks = this.all<TaskRow>(`SELECT * FROM tasks ORDER BY due_at ASC`)
    const nowStr = now()
    const in48 = fmt(new Date(Date.now() + 48 * 3600 * 1000))
    const weekAgo = fmt(new Date(Date.now() - 7 * 24 * 3600 * 1000))
    const { pairs, ids } = computeConflicts(tasks)

    const todayStr = nowStr.slice(0, 10)
    const today = tasks.filter((t) => t.status !== 'done' && t.due_at && t.due_at.slice(0, 10) === todayStr)
    const soon = tasks.filter((t) => t.status !== 'done' && t.due_at && t.due_at >= nowStr && t.due_at <= in48)
    const overdue = tasks.filter((t) => t.status !== 'done' && t.due_at && t.due_at < nowStr)
    const doneThisWeek = tasks.filter((t) => t.status === 'done' && t.done_at && t.done_at >= weekAgo)
    const createdThisWeek = tasks.filter((t) => t.created_at >= weekAgo)

    const days: { date: string; label: string; created: number; done: number }[] = []
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 24 * 3600 * 1000)
      const key = fmt(d).slice(0, 10)
      days.push({
        date: key,
        label: ['日', '一', '二', '三', '四', '五', '六'][d.getDay()],
        created: tasks.filter((t) => t.created_at.slice(0, 10) === key).length,
        done: tasks.filter((t) => (t.done_at || '').slice(0, 10) === key).length
      })
    }

    return {
      today: today.length,
      soon: soon.length,
      overdue: overdue.length,
      doneThisWeek: doneThisWeek.length,
      createdThisWeek: createdThisWeek.length,
      conflictCount: pairs.length,
      conflictTaskIds: Array.from(ids),
      open: tasks.filter((t) => t.status !== 'done').length,
      total: tasks.length,
      days,
      upcoming: soon.slice(0, 6),
      overdueList: overdue.slice(0, 4)
    }
  }

  // ---------- demo data ----------

  noticeCount(): number {
    return this.one<{ c: number }>(`SELECT COUNT(*) AS c FROM notices`)?.c || 0
  }

  seedDemo(force = false): void {
    if (!force && this.noticeCount() > 0) return

    const mk = (kind: string, fileName: string) => this.createSource({ kind, fileName, content: fileName })

    const d = (offsetDays: number, hh: number, mm: number): string => {
      const x = new Date()
      x.setDate(x.getDate() + offsetDays)
      x.setHours(hh, mm, 0, 0)
      return fmt(x)
    }

    // 1. 常规作业
    const n1 = this.createNotice({
      sourceId: mk('image', '示例截图-数字经济作业.png').id,
      course: '数字经济概论',
      title: '第 15 周课程作业',
      rawText: '【数字经济概论】各位同学好，下周五 23:59 前提交《平台经济调研报告》，字数不少于 3000 字，提交至学习通作业区。迟交按 80% 计分。',
      postedAt: d(-4, 10, 12),
      isDemo: true
    })
    this.createItems(n1.id, 'demo', [{
      title: '提交《平台经济调研报告》', course: '数字经济概论', kind: '作业',
      due_text: '下周五 23:59', due_at: d(5, 23, 59), precision: 'datetime',
      location: '学习通作业区', evidence: '下周五 23:59 前提交《平台经济调研报告》',
      confidence: 0.93, factors: ['任务名完整 +0.30', '识别到课程 +0.15', '截止时间精确到分钟 +0.35', '有地点 +0.10', '有原文依据 +0.05'],
      steps: ['翻出调研提纲，补齐平台经济数据', '按课程模板写完 3000 字报告', '导出 PDF 并上传学习通'],
      effort_min: 180, next_action: '打开调研提纲，先补数据'
    }])
    this.confirmNotice(n1.id, this.all<ItemRow>(`SELECT id FROM extracted_items WHERE notice_id = ?`, [n1.id]).map((x) => x.id), 'new')

    // 2. 实验课（会形成时间冲突）
    const n2 = this.createNotice({
      sourceId: mk('text', '粘贴文本-云计算实验四.txt').id,
      course: '云计算技术',
      title: '实验四上机安排',
      rawText: '【云计算技术】实验四安排：明天下午 3:00 在鉴湖校区实验楼 A-302 上机，实验报告需在实验结束后三天内提交。请提前安装 Docker。',
      postedAt: d(-1, 16, 40),
      isDemo: true
    })
    this.createItems(n2.id, 'demo', [{
      title: '实验四上机（Docker 集群）', course: '云计算技术', kind: '实验',
      due_text: '明天下午 3:00', due_at: d(1, 15, 0), precision: 'datetime',
      location: '鉴湖校区实验楼 A-302', evidence: '明天下午 3:00 在鉴湖校区实验楼 A-302 上机',
      confidence: 0.9, factors: ['任务名完整 +0.30', '识别到课程 +0.15', '截止时间精确到分钟 +0.35', '有地点 +0.10'],
      steps: ['提前看 Docker 镜像和容器命令', '到 A-302 跟老师做完实验四', '整理实验截图和结果'],
      effort_min: 120, next_action: '先看 Docker 镜像和容器命令'
    }])
    this.confirmNotice(n2.id, this.all<ItemRow>(`SELECT id FROM extracted_items WHERE notice_id = ?`, [n2.id]).map((x) => x.id), 'new')

    // 3. 考试（高优先级）
    const n3 = this.createNotice({
      sourceId: mk('image', '示例截图-形势与政策考试.png').id,
      course: '形势与政策',
      title: '期末考试安排',
      rawText: '【形势与政策】期末考试安排：下下周三上午 9:00-11:00 在教四 301 闭卷考试，考试范围为本学期全部专题，请携带学生证。',
      postedAt: d(-3, 9, 5),
      isDemo: true
    })
    this.createItems(n3.id, 'demo', [{
      title: '形势与政策期末考试', course: '形势与政策', kind: '考试',
      due_text: '下下周三上午 9:00', due_at: d(10, 9, 0), precision: 'datetime',
      location: '教四 301', evidence: '下下周三上午 9:00-11:00 在教四 301 闭卷考试',
      confidence: 0.95, factors: ['任务名完整 +0.30', '识别到课程 +0.15', '截止时间精确到分钟 +0.35', '有地点 +0.10', '有原文依据 +0.05'],
      steps: ['按专题目录过一遍课件', '整理易错概念和公式', '带学生证提前到教四 301'],
      effort_min: 240, next_action: '打开课件，按专题过一遍'
    }])
    this.confirmNotice(n3.id, this.all<ItemRow>(`SELECT id FROM extracted_items WHERE notice_id = ?`, [n3.id]).map((x) => x.id), 'new')

    // 4. 改期（含版本历史）
    const n4 = this.createNotice({
      sourceId: mk('text', '班级群-讲座改期.txt').id,
      course: '数字经济概论',
      title: '平台经济讲座（改期）',
      rawText: '@全体成员 数字经济概论课程原定今晚 19:00 的讲座因故调整，改到明天下午 4:00，地点不变（图书馆报告厅）。',
      postedAt: d(-1, 20, 30),
      isDemo: true
    })
    this.createItems(n4.id, 'demo', [{
      title: '平台经济专题讲座', course: '数字经济概论', kind: '活动',
      due_text: '明天下午 4:00', due_at: d(1, 16, 0), precision: 'datetime',
      location: '图书馆报告厅', evidence: '改到明天下午 4:00，地点不变（图书馆报告厅）',
      confidence: 0.88, factors: ['任务名完整 +0.30', '识别到课程 +0.15', '截止时间精确到分钟 +0.35', '有地点 +0.10'],
      steps: ['确认明天下午 4 点没有别的安排', '提前 10 分钟到图书馆报告厅', '记下老师讲的三个重点'],
      effort_min: 90, next_action: '先看明天的日程有没有撞车'
    }])
    this.confirmNotice(n4.id, this.all<ItemRow>(`SELECT id FROM extracted_items WHERE notice_id = ?`, [n4.id]).map((x) => x.id), 'new')
    this.replaceNoticeText(n4.id, n4.raw_text, '改期：今晚 19:00 → 明天 16:00')

    // 5. 小组作业（与实验四形成 90 分钟冲突）
    const n5 = this.createNotice({
      sourceId: mk('text', '粘贴文本-人工智能小组作业.txt').id,
      course: '人工智能基础',
      title: 'BP 神经网络小组作业',
      rawText: '【人工智能基础】小组作业：请各小组在今晚 21:30 前提交 BP 神经网络实验代码与报告压缩包，命名格式为"组号-课程名"。每组 4-5 人。',
      postedAt: d(0, 8, 15),
      isDemo: true
    })
    this.createItems(n5.id, 'demo', [{
      title: '提交 BP 神经网络实验代码与报告', course: '人工智能基础', kind: '作业',
      due_text: '今晚 21:30', due_at: d(0, 21, 30), precision: 'datetime',
      location: '学习通',
      evidence: '在今晚 21:30 前提交 BP 神经网络实验代码与报告压缩包',
      confidence: 0.86, factors: ['任务名完整 +0.30', '识别到课程 +0.15', '截止时间精确到分钟 +0.35', '有原文依据 +0.05'],
      steps: ['先检查代码能不能跑通', '补实验结果图和误差分析', '按“组号-课程名”打包上传'],
      effort_min: 150, next_action: '先跑一遍 BP 代码'
    }])
    this.confirmNotice(n5.id, this.all<ItemRow>(`SELECT id FROM extracted_items WHERE notice_id = ?`, [n5.id]).map((x) => x.id), 'new')

    // 一条已完成的历史任务，让周报和完成率有数据
    const n6 = this.createNotice({
      sourceId: mk('text', '示例-英语四级报名.txt').id,
      course: '大学英语',
      title: '四级报名缴费凭证',
      rawText: '【大学英语】四级报名表已统一提交，缴费凭证请在今晚前发到学委邮箱，逾期视为放弃本次报名。',
      postedAt: d(-6, 10, 0),
      isDemo: true
    })
    this.createItems(n6.id, 'demo', [{
      title: '核对四级报名缴费凭证', course: '大学英语', kind: '作业',
      due_text: '今晚前', due_at: d(-3, 18, 0), precision: 'date',
      location: '学委邮箱', evidence: '缴费凭证请在今晚前发到学委邮箱',
      confidence: 0.72, factors: ['任务名完整 +0.30', '识别到课程 +0.15', '只精确到日期 +0.22', '有原文依据 +0.05'],
      steps: ['找到四级报名缴费截图', '发到学委邮箱并确认收到'],
      effort_min: 15, next_action: '翻相册找缴费截图'
    }])
    this.confirmNotice(n6.id, this.all<ItemRow>(`SELECT id FROM extracted_items WHERE notice_id = ?`, [n6.id]).map((x) => x.id), 'new')
    this.exec(`UPDATE tasks SET status = 'done', done_at = ?, is_demo = 1 WHERE notice_id = ?`, [d(-3, 17, 20), n6.id])

    // 让创建时间跟随通知时间，周节奏图才有层次，而不是全挤在今天
    this.exec(`UPDATE tasks SET created_at = COALESCE((SELECT posted_at FROM notices WHERE notices.id = tasks.notice_id), created_at), is_demo = 1`)
    this.persistNow()
  }

  resetData(): void {
    for (const table of ['audit_logs', 'ai_runs', 'extracted_items', 'notice_versions', 'tasks', 'notices', 'sources']) {
      this.exec(`DELETE FROM ${table}`)
    }
    this.persistNow()
  }

  exportAll(): any {
    return {
      app: 'CourseSentry',
      version: '1.2.1',
      exportedAt: now(),
      sources: this.all(`SELECT * FROM sources`),
      notices: this.all(`SELECT * FROM notices`),
      notice_versions: this.all(`SELECT * FROM notice_versions`),
      extracted_items: this.all(`SELECT * FROM extracted_items`),
      tasks: this.all(`SELECT * FROM tasks`),
      audit_logs: this.all(`SELECT * FROM audit_logs`),
      ai_runs: this.all(`SELECT * FROM ai_runs`)
    }
  }

  /** 后台"导出本表"用，白名单限制，避免 SQL 注入 */
  exportTable(table: string): any[] {
    const allowed = ['sources', 'notices', 'notice_versions', 'extracted_items', 'tasks', 'audit_logs', 'ai_runs']
    if (!allowed.includes(table)) throw new Error('不支持导出这张表')
    return this.all(`SELECT * FROM ${table} ORDER BY created_at DESC LIMIT 5000`)
  }

  /** 后台控制台用：一次取回 7 张表的样本、计数和数据库文件信息 */
  adminSnapshot(): any {
    const counts: Record<string, number> = {}
    for (const t of ['sources', 'notices', 'notice_versions', 'extracted_items', 'tasks', 'audit_logs', 'ai_runs']) {
      counts[t] = this.one<{ c: number }>(`SELECT COUNT(*) AS c FROM ${t}`)?.c || 0
    }

    let fileSize = 0
    let fileMtime = ''
    try {
      const st = fs.statSync(this.file)
      fileSize = st.size
      fileMtime = st.mtime.toISOString()
    } catch {
      /* 首次启动前文件可能还没落盘 */
    }

    return {
      counts,
      file: { path: this.file, size: fileSize, mtime: fileMtime },
      sources: this.all(
        `SELECT s.*, (SELECT COUNT(*) FROM notices n WHERE n.source_id = s.id) AS notice_count
         FROM sources s ORDER BY s.created_at DESC LIMIT 100`
      ),
      notices: this.all(
        `SELECT n.id, n.course, n.title, n.status, n.is_demo, n.posted_at, n.created_at, n.updated_at,
          substr(n.raw_text, 1, 220) AS preview, s.kind AS source_kind,
          (SELECT COUNT(*) FROM notice_versions v WHERE v.notice_id = n.id) AS version_count,
          (SELECT COUNT(*) FROM extracted_items i WHERE i.notice_id = n.id) AS item_count,
          (SELECT COUNT(*) FROM tasks t WHERE t.notice_id = n.id) AS task_count
         FROM notices n LEFT JOIN sources s ON s.id = n.source_id
         ORDER BY n.created_at DESC LIMIT 200`
      ),
      items: this.all(
        `SELECT i.id, i.notice_id, i.kind, i.title, i.course, i.due_text, i.due_at, i.precision,
          i.location, i.confidence, i.status, i.created_at, n.title AS notice_title
         FROM extracted_items i LEFT JOIN notices n ON n.id = i.notice_id
         ORDER BY i.created_at DESC LIMIT 200`
      ),
      audit: this.all(`SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 120`),
      runs: this.all(
        `SELECT id, notice_id, provider, model, mode, prompt_version, input_chars, status, error, latency_ms, created_at
         FROM ai_runs ORDER BY created_at DESC LIMIT 80`
      )
    }
  }

  logAiRun(row: {
    noticeId: string | null
    provider: string
    model: string
    mode: string
    promptVersion: string
    inputChars: number
    output: any
    status: string
    error?: string
    latencyMs: number
  }): string {
    const id = uid()
    this.exec(
      `INSERT INTO ai_runs (id, notice_id, provider, model, mode, prompt_version, input_chars, output_json, status, error, latency_ms, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, row.noticeId, row.provider, row.model, row.mode, row.promptVersion, row.inputChars,
        JSON.stringify(row.output || null), row.status, row.error || '', row.latencyMs, now()]
    )
    return id
  }

  close(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.persistNow()
  }
}

export const store = new Store()


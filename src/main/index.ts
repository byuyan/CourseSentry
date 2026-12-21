import { app, BrowserWindow, ipcMain, dialog, shell, Notification, nativeImage, clipboard } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import { store } from './db'
import { extractNotice, summarizeWeek, testConnection, planTonight, PROMPT_VERSION, PLAN_PROMPT_VERSION } from './ai'
import { runRulesVsAiEval } from './aiEval'
import { runAgent, confirmAgent, agentState, resetAgentSessions } from './agent'
import { recognizeImage, disposeOcr } from './ocr'
import { extractPdfText, extractPdfFromBuffer } from './pdf'
import { initSettings, publicSettings, saveSettings, readSettings } from './settings'
import {
  initAuth,
  authState,
  register as registerAccount,
  login as loginAccount,
  logout as logoutAccount,
  selectAccount,
  updateProfile,
  changePassword,
  resetAccount,
  resetPassword,
  deleteAccount,
  accountDataDir,
  isSignedIn,
  autoSignInIfUnlocked
} from './auth'
import { detectRelation } from './logic'
import { parseDue } from './timeparse'

const isDev = !app.isPackaged
const explicitDataDir = process.env.CS_DATA_DIR
// 业务数据和 Chromium 缓存都放进独立的顶级目录；userData 与 sessionData 同时切换，
// 避免 Electron 仍去读旧的 Roaming 配置根，把启动卡死。
const appDataRoot = process.env.APPDATA || app.getPath('appData')
const legacyRoot = path.join(appDataRoot, 'coursesentry')
const dataDir = explicitDataDir || path.join(appDataRoot, 'CourseSentryData')

fs.mkdirSync(dataDir, { recursive: true })
if (!explicitDataDir) {
  for (const file of ['auth.json', 'coursesentry.db', 'settings.json']) {
    const src = path.join(legacyRoot, file)
    const dst = path.join(dataDir, file)
    if (fs.existsSync(src) && !fs.existsSync(dst)) {
      try {
        fs.copyFileSync(src, dst)
      } catch (e) {
        console.error('[migrate]', file, e)
      }
    }
  }
}

app.setPath('userData', dataDir)
app.setPath('sessionData', path.join(dataDir, 'chromium'))

let mainWindow: BrowserWindow | null = null
const notified = new Set<string>()

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 1000,
    minHeight: 680,
    show: false,
    backgroundColor: '#F7F8FA',
    title: '课讯哨兵 CourseSentry',
    titleBarStyle: 'hidden',
    thickFrame: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.on('ready-to-show', () => mainWindow?.show())
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (isDev && devUrl) {
    mainWindow.loadURL(devUrl)
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

function ok<T>(data: T) {
  return { ok: true as const, data }
}
function fail(message: string) {
  return { ok: false as const, error: message }
}

/** 登录/新建账户后，把 Store 切到这个账户自己的数据目录。 */
async function useAccountStore(accountId?: string | null): Promise<void> {
  const id = accountId || authState().selectedId
  if (!id) return
  await store.switchAccount(accountDataDir(id))
}

/** 导出给系统日历的 .ics；每个任务带 24 小时和 2 小时两个 VALARM。 */
function tasksToIcs(tasks: any[]): string {
  const esc = (s: any): string =>
    String(s ?? '')
      .replace(/\\/g, '\\\\')
      .replace(/\n/g, '\\n')
      .replace(/,/g, '\\,')
      .replace(/;/g, '\\;')
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//CourseSentry//Course Task Calendar//CN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH'
  ]
  for (const t of tasks) {
    if (!t.due_at) continue
    const start = new Date(t.due_at)
    if (Number.isNaN(start.getTime())) continue
    const dt = start.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
    lines.push('BEGIN:VEVENT')
    lines.push(`UID:${t.id}@coursesentry.local`)
    lines.push(`DTSTAMP:${stamp}`)
    lines.push(`DTSTART:${dt}`)
    lines.push(`SUMMARY:${esc(t.title)}`)
    lines.push(`DESCRIPTION:${esc([t.course, t.location, '由课讯哨兵导出'].filter(Boolean).join(' · '))}`)
    if (t.location) lines.push(`LOCATION:${esc(t.location)}`)
    lines.push('BEGIN:VALARM', 'TRIGGER:-PT24H', 'ACTION:DISPLAY', 'DESCRIPTION:课讯哨兵 24 小时提醒', 'END:VALARM')
    lines.push('BEGIN:VALARM', 'TRIGGER:-PT2H', 'ACTION:DISPLAY', 'DESCRIPTION:课讯哨兵 2 小时提醒', 'END:VALARM')
    lines.push('END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  return lines.join('\r\n')
}

/** CSV 带 BOM，Excel 直接打开不乱码 */
function toCsv(rows: any[]): string {
  if (!rows.length) return '\ufeff'
  const cols = Object.keys(rows[0])
  const esc = (v: any): string => {
    const s = v === null || v === undefined ? '' : String(v)
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const head = cols.join(',')
  const body = rows.map((r) => cols.map((c) => esc(r[c])).join(',')).join('\n')
  return `\ufeff${head}\n${body}`
}

function handle(channel: string, fn: (...args: any[]) => any): void {
  ipcMain.handle(channel, async (_e, ...args) => {
    try {
      if (!PUBLIC_CHANNELS.has(channel) && !isSignedIn()) {
        return fail('请先登录本机账户')
      }
      return ok(await fn(...args))
    } catch (e: any) {
      console.error(`[ipc:${channel}]`, e)
      return fail(e?.message || String(e))
    }
  })
}

/** 登录前也要能调用的通道：账户本身、窗口按钮、版本信息 */
const PUBLIC_CHANNELS = new Set([
  'auth:state',
  'auth:setup',
  'auth:register',
  'auth:login',
  'auth:select',
  'auth:resetAccount',
  'auth:resetPassword',
  'window:minimize',
  'window:maximize',
  'window:close',
  'app:info'
])

/** 截图类图片先统一放大到合适宽度再送 OCR，中文小字识别率会明显好一些 */
function preprocessImage(buf: Buffer): Buffer {
  try {
    const img = nativeImage.createFromBuffer(buf)
    if (img.isEmpty()) return buf
    const { width } = img.getSize()
    if (width <= 0) return buf
    const target = width < 900 ? Math.min(width * 2, 1600) : Math.min(width, 1800)
    if (Math.abs(target - width) < 40) return img.toPNG()
    return img.resize({ width: target, quality: 'best' }).toPNG()
  } catch {
    return buf
  }
}

function kindOf(filePath: string): 'image' | 'pdf' | 'text' | 'unknown' {
  const ext = path.extname(filePath).toLowerCase()
  if (['.png', '.jpg', '.jpeg', '.bmp', '.webp', '.tif', '.tiff'].includes(ext)) return 'image'
  if (ext === '.pdf') return 'pdf'
  if (['.txt', '.md', '.markdown', '.text'].includes(ext)) return 'text'
  return 'unknown'
}

function registerIpc(): void {
  // ---------- 本机多账户 ----------
  handle('auth:state', () => authState())
  handle('auth:setup', async (name: string, password: string) => {
    const state = registerAccount(name, password)
    await useAccountStore(state.selectedId)
    return authState()
  })
  handle('auth:register', async (name: string, password: string) => {
    const state = registerAccount(name, password)
    await useAccountStore(state.selectedId)
    return authState()
  })
  handle('auth:login', async (accountId: string, password: string) => {
    resetAgentSessions()
    const state = loginAccount(accountId, password)
    await useAccountStore(state.selectedId)
    return authState()
  })
  handle('auth:select', (id: string) => {
    resetAgentSessions()
    return selectAccount(id)
  })
  handle('auth:logout', () => {
    resetAgentSessions()
    return logoutAccount()
  })
  handle('auth:update', (patch: any) => updateProfile(patch))
  handle('auth:changePassword', (current: string, next: string) => changePassword(current, next))
  handle('auth:resetAccount', (id?: string) => resetAccount(id))
  handle('auth:resetPassword', async (id: string, name: string, password: string) => {
    const state = resetPassword(id, name, password)
    await useAccountStore(state.selectedId)
    return authState()
  })
  handle('auth:delete', (id: string) => deleteAccount(id))

  // ---------- 后台管理 ----------
  handle('admin:snapshot', () => store.adminSnapshot())

  handle('admin:exportTable', async (table: string) => {
    const rows = store.exportTable(table)
    const result = await dialog.showSaveDialog(mainWindow!, {
      title: '导出表数据',
      defaultPath: `${table}-${new Date().toISOString().slice(0, 10)}.csv`,
      filters: [{ name: 'CSV', extensions: ['csv'] }]
    })
    if (result.canceled || !result.filePath) return { saved: false }
    const csv = toCsv(rows)
    fs.writeFileSync(result.filePath, csv, 'utf8')
    return { saved: true, path: result.filePath, rows: rows.length }
  })

  // ---------- 设置 ----------
  handle('settings:get', () => publicSettings())
  handle('settings:save', (patch: any) => {
    saveSettings(patch)
    return publicSettings()
  })
  handle('settings:test', () => testConnection())
  handle('settings:notifyTest', () => {
    if (Notification.isSupported()) {
      new Notification({
        title: '课讯哨兵',
        body: '这是一条测试提醒：明天 23:59 前要交《平台经济调研报告》'
      }).show()
      return { shown: true }
    }
    return { shown: false, reason: '当前系统不支持通知' }
  })

  // ---------- 剪贴板 ----------
  handle('clipboard:readText', () => clipboard.readText())

  // ---------- 文件导入 ----------
  handle('file:pick', async () => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: '选择课程通知文件',
      properties: ['openFile'],
      filters: [
        { name: '课程通知', extensions: ['png', 'jpg', 'jpeg', 'bmp', 'webp', 'pdf', 'txt', 'md'] }
      ]
    })
    if (result.canceled || !result.filePaths.length) return { canceled: true }
    const filePath = result.filePaths[0]
    return { canceled: false, filePath, fileName: path.basename(filePath), kind: kindOf(filePath) }
  })

  handle('ingest:file', async (filePath: string) => {
    const kind = kindOf(filePath)
    const fileName = path.basename(filePath)
    const stat = fs.statSync(filePath)

    if (kind === 'image') {
      const raw = fs.readFileSync(filePath)
      const prepared = preprocessImage(raw)
      const ocr = await recognizeImage(prepared)
      const source = store.createSource({ kind: 'image', fileName, filePath, content: fileName, size: stat.size })
      return {
        sourceId: source.id,
        kind: 'image',
        fileName,
        text: ocr.text,
        ocr: { confidence: ocr.confidence, ms: ocr.ms },
        warning: ocr.text.length < 8 ? '几乎没有识别出文字，可能图片太糊或不是通知截图' : undefined
      }
    }

    if (kind === 'pdf') {
      const { text, pages } = await extractPdfText(filePath)
      const source = store.createSource({ kind: 'pdf', fileName, filePath, content: fileName, size: stat.size })
      return {
        sourceId: source.id,
        kind: 'pdf',
        fileName,
        text,
        pages,
        warning: text.trim().length < 10 ? '这个 PDF 里抽不到文字，可能是扫描件。请改用截图识别或粘贴文本' : undefined
      }
    }

    if (kind === 'text') {
      let text = fs.readFileSync(filePath, 'utf8')
      if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
      const source = store.createSource({ kind: 'text', fileName, filePath, content: text, size: stat.size })
      return { sourceId: source.id, kind: 'text', fileName, text }
    }

    throw new Error('不支持的文件类型，请选择图片、PDF、TXT 或 Markdown')
  })

  handle('ingest:buffer', async (bytes: ArrayBuffer, fileName: string) => {
    const buf = Buffer.from(bytes)
    const kind = kindOf(fileName)

    if (kind === 'image') {
      const ocr = await recognizeImage(preprocessImage(buf))
      const source = store.createSource({ kind: 'image', fileName, content: fileName, size: buf.length })
      return {
        sourceId: source.id,
        kind: 'image',
        fileName,
        text: ocr.text,
        ocr: { confidence: ocr.confidence, ms: ocr.ms },
        warning: ocr.text.length < 8 ? '几乎没有识别出文字，可能图片太糊或不是通知截图' : undefined
      }
    }

    if (kind === 'pdf') {
      const { text, pages } = await extractPdfFromBuffer(buf)
      const source = store.createSource({ kind: 'pdf', fileName, content: fileName, size: buf.length })
      return {
        sourceId: source.id,
        kind: 'pdf',
        fileName,
        text,
        pages,
        warning: text.trim().length < 10 ? '这个 PDF 里抽不到文字，可能是扫描件。请改用截图识别或粘贴文本' : undefined
      }
    }

    if (kind === 'text') {
      const text = new TextDecoder('utf-8').decode(buf)
      const source = store.createSource({ kind: 'text', fileName, content: text, size: buf.length })
      return { sourceId: source.id, kind: 'text', fileName, text }
    }

    throw new Error('不支持的文件类型，请选择图片、PDF、TXT 或 Markdown')
  })

  handle('time:parse', (phrase: string, anchor?: string) => {
    return parseDue(phrase, anchor ? new Date(anchor) : new Date())
  })

  handle('ingest:text', (text: string, label?: string) => {
    const source = store.createSource({ kind: 'text', fileName: label || '粘贴的文本', content: text })
    return { sourceId: source.id, kind: 'text', fileName: label || '粘贴的文本', text }
  })

  handle('ocr:recognizeBuffer', async (bytes: ArrayBuffer) => {
    const buf = Buffer.from(bytes)
    const ocr = await recognizeImage(preprocessImage(buf))
    return ocr
  })

  // ---------- 通知 ----------
  handle('notice:create', (input: any) => {
    return store.createNotice({
      sourceId: input.sourceId,
      course: input.course,
      title: input.title,
      rawText: input.rawText,
      postedAt: input.postedAt,
      isDemo: input.isDemo
    })
  })

  handle('notice:list', (limit?: number) => store.listNotices(limit || 30))
  handle('notice:get', (id: string) => store.getNotice(id))
  handle('notice:meta', (id: string, patch: any) => {
    store.setNoticeMeta(id, patch)
    return store.getNotice(id)
  })

  handle('ai:extract', async (input: { noticeId: string; rawText: string; postedAt?: string }) => {
    const t0 = Date.now()
    const result = await extractNotice(input.rawText, input.postedAt)
    const notice = store.getNotice(input.noticeId)
    if (!notice) throw new Error('通知不存在')

    // 关系判定全部由代码完成
    const existing = store.listConfirmedNotices()
    const relation = detectRelation(
      {
        title: result.items[0]?.title || notice.notice.title || '',
        course: result.items[0]?.course || notice.notice.course || '',
        rawText: input.rawText,
        dueAt: result.items[0]?.due_at || null
      },
      existing
    )

    const items = store.createItems(
      input.noticeId,
      'run',
      result.items.map((it) => ({
        ...it,
        factors: it.factors
      }))
    )
    const runId = store.logAiRun({
      noticeId: input.noticeId,
      provider: result.provider,
      model: result.model,
      mode: result.mode,
      promptVersion: PROMPT_VERSION,
      inputChars: input.rawText.length,
      output: result,
      status: 'success',
      latencyMs: Date.now() - t0
    })
    store.setNoticeMeta(input.noticeId, {
      course: result.items[0]?.course || notice.notice.course || '',
      title: notice.notice.title || (result.items[0]?.title ?? '').slice(0, 24)
    })
    store.audit('notice', input.noticeId, 'ai_extract', {
      mode: result.mode, model: result.model, items: result.items.length, runId
    })

    return { ...result, items, runId, relation }
  })

  handle('notice:confirm', (input: any) => {
    const res = store.confirmNotice(input.noticeId, input.itemIds, input.mode || 'new', input.targetTaskId)
    return { ...res, tasks: store.listTasks() }
  })

  handle('notice:ignore', (noticeId: string) => {
    store.setNoticeMeta(noticeId, { status: 'ignored' })
    store.audit('notice', noticeId, 'ignore', {})
    return true
  })

  handle('item:update', (id: string, patch: any) => {
    store.updateItem(id, patch)
    return true
  })

  // ---------- 任务 ----------
  handle('tasks:list', () => store.listTasks())
  handle('tasks:toggle', (id: string) => store.toggleTask(id))
  handle('tasks:update', (id: string, patch: any) => {
    store.updateTask(id, patch)
    return store.listTasks()
  })
  handle('tasks:delete', (id: string) => {
    store.deleteTask(id)
    return store.listTasks()
  })
  handle('tasks:restore', (id: string) => {
    store.restoreTask(id)
    return store.listTasks()
  })
  handle('tasks:createManual', (input: any) => {
    const source = store.createSource({ kind: 'manual', fileName: '手动添加', content: input.title })
    const notice = store.createNotice({
      sourceId: source.id,
      course: input.course,
      title: input.title,
      rawText: `【手动添加】${input.title}${input.due_text ? `，截止 ${input.due_text}` : ''}`,
      postedAt: new Date().toISOString()
    })
    const item = store.createItems(notice.id, 'manual', [{
      title: input.title,
      course: input.course || '',
      kind: input.kind || '作业',
      due_text: input.due_text || '',
      due_at: input.due_at || null,
      precision: input.due_at ? 'datetime' : 'none',
      location: input.location || '',
      evidence: '手动添加',
      confidence: 1,
      factors: ['手动录入 +1.00']
    }])
    store.confirmNotice(notice.id, item.map((i) => i.id), 'new')
    return store.listTasks()
  })

  // ---------- 统计与数据 ----------
  handle('stats:week', () => store.weekStats())
  handle('ai:weekSummary', async (stats: any) => summarizeWeek(stats))
  handle('ai:planTonight', async (availableMin: number) => {
    const t0 = Date.now()
    const { tasks } = store.listTasks()
    const open = tasks.filter((t) => t.status !== 'done')
    const result = await planTonight(open, availableMin)
    const runId = store.logAiRun({
      noticeId: null,
      provider: result.provider,
      model: result.model,
      mode: result.mode,
      promptVersion: PLAN_PROMPT_VERSION,
      inputChars: JSON.stringify(open).length,
      output: result,
      status: 'success',
      latencyMs: Date.now() - t0
    })
    store.audit('app', 'tonight_plan', 'ai_plan', {
      model: result.model, blocks: result.blocks.length, minutes: availableMin, runId
    })
    return { ...result, runId }
  })
  handle('ai:evalRules', async (opts?: any) => runRulesVsAiEval(opts))

  // ---------- 一句话指挥（模型驱动的 Agent，读写全流程） ----------
  handle('ai:agentRun', async (instruction: string) => runAgent(instruction))
  handle('ai:agentConfirm', async (runId: string, approve: boolean) => confirmAgent(runId, approve))
  handle('ai:agentState', () => agentState())

  handle('data:export', async () => {
    const result = await dialog.showSaveDialog(mainWindow!, {
      title: '导出当前账户的数据',
      defaultPath: `课程哨兵数据-${new Date().toISOString().slice(0, 10)}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
    if (result.canceled || !result.filePath) return { saved: false }
    fs.writeFileSync(result.filePath, JSON.stringify(store.exportAll(), null, 2), 'utf8')
    return { saved: true, path: result.filePath }
  })

  handle('calendar:export', async () => {
    const { tasks } = store.listTasks()
    const open = tasks.filter((t) => t.status !== 'done' && t.due_at)
    if (!open.length) throw new Error('没有带截止时间的待办任务可导出')
    const result = await dialog.showSaveDialog(mainWindow!, {
      title: '导出到系统日历',
      defaultPath: `课讯哨兵-课程日历-${new Date().toISOString().slice(0, 10)}.ics`,
      filters: [{ name: 'iCalendar', extensions: ['ics'] }]
    })
    if (result.canceled || !result.filePath) return { saved: false }
    fs.writeFileSync(result.filePath, tasksToIcs(open), 'utf8')
    return { saved: true, path: result.filePath, count: open.length }
  })

  handle('data:backup', async () => {
    const result = await dialog.showSaveDialog(mainWindow!, {
      title: '备份当前账户数据库',
      defaultPath: `coursesentry-backup-${new Date().toISOString().slice(0, 10)}.db`,
      filters: [{ name: 'SQLite 数据库', extensions: ['db'] }]
    })
    if (result.canceled || !result.filePath) return { saved: false }
    store.persistNow()
    fs.copyFileSync(store.currentFile(), result.filePath)
    return { saved: true, path: result.filePath }
  })

  handle('data:reset', () => {
    store.resetData()
    return true
  })

  handle('data:seed', () => {
    store.resetData()
    store.seedDemo(true)
    return store.listTasks()
  })

  handle('app:info', () => ({
    version: app.getVersion(),
    electron: process.versions.electron,
    node: process.versions.node,
    chrome: process.versions.chrome,
    dataDir: app.getPath('userData'),
    accountDir: path.dirname(store.currentFile()),
    platform: `${process.platform} ${process.arch}`,
    promptVersion: readSettings().promptVersion
  }))

  handle('app:openDataDir', async () => {
    await shell.openPath(path.dirname(store.currentFile()))
    return true
  })

  // ---------- 自绘窗口控制 ----------
  handle('window:minimize', () => {
    mainWindow?.minimize()
    return true
  })
  handle('window:maximize', () => {
    if (!mainWindow) return { maximized: false }
    if (mainWindow.isMaximized()) mainWindow.unmaximize()
    else mainWindow.maximize()
    return { maximized: mainWindow.isMaximized() }
  })
  handle('window:close', () => {
    mainWindow?.close()
    return true
  })
}

function startReminderLoop(): void {
  const check = () => {
    try {
      if (!isSignedIn() || !readSettings().remindEnabled) return
      if (!Notification.isSupported()) return
      const { tasks } = store.listTasks()
      const nowMs = Date.now()
      for (const t of tasks) {
        if (t.status === 'done' || !t.due_at) continue
        const due = new Date(t.due_at).getTime()
        const diff = due - nowMs
        if (!Number.isFinite(diff) || diff <= 0) continue
        const hours = Math.floor(diff / 3_600_000)
        const minutes = Math.round((diff % 3_600_000) / 60_000)
        const timeText = `${t.due_at.replace('T', ' ')}`
        if (diff <= 2 * 3_600_000 && !notified.has(`${t.id}:2h`)) {
          notified.add(`${t.id}:2h`)
          new Notification({
            title: `不到 2 小时：${t.title}`,
            body: `${t.course || '课程任务'} · 截止 ${timeText}，还有 ${Math.max(1, hours)} 小时 ${minutes} 分`
          }).show()
        } else if (diff > 2 * 3_600_000 && diff <= 24 * 3_600_000 && !notified.has(`${t.id}:24h`)) {
          notified.add(`${t.id}:24h`)
          new Notification({
            title: `24 小时内截止：${t.title}`,
            body: `${t.course || '课程任务'} · ${timeText} 前要交，还有约 ${hours} 小时`
          }).show()
        }
      }
    } catch (e) {
      console.error('[reminder]', e)
    }
  }
  setTimeout(check, 6000)
  setInterval(check, 60 * 1000)
}

app.whenReady().then(async () => {
  initSettings(dataDir)
  initAuth(dataDir)
  const unlocked = autoSignInIfUnlocked()
  await store.init(dataDir)
  if (unlocked) {
    try {
      const id = authState().selectedId
      if (id) await store.switchAccount(accountDataDir(id))
    } catch (e) {
      console.error('[account:startup]', e)
    }
  }
  if (process.env.CS_SEED === '1') {
    store.seedDemo(false)
  }
  registerIpc()
  createWindow()
  startReminderLoop()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  store.close()
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  store.close()
  disposeOcr()
})

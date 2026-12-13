import { app, BrowserWindow, ipcMain, dialog, shell, Notification, nativeImage } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import { store } from './db'
import { extractNotice, summarizeWeek, testConnection, PROMPT_VERSION } from './ai'
import { recognizeImage, disposeOcr } from './ocr'
import { extractPdfText, extractPdfFromBuffer } from './pdf'
import { initSettings, publicSettings, saveSettings, readSettings } from './settings'
import { initAuth, authState, setup as setupAccount, login as loginAccount, logout as logoutAccount, updateProfile, changePassword, resetAccount, isSignedIn, autoSignInIfUnlocked } from './auth'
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
  'auth:login',
  'auth:resetAccount',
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
  // ---------- 本机账户 ----------
  handle('auth:state', () => authState())
  handle('auth:setup', (name: string, password: string) => setupAccount(name, password))
  handle('auth:login', (password: string) => loginAccount(password))
  handle('auth:logout', () => logoutAccount())
  handle('auth:update', (patch: any) => updateProfile(patch))
  handle('auth:changePassword', (current: string, next: string) => changePassword(current, next))
  handle('auth:resetAccount', () => resetAccount())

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

  handle('data:export', async () => {
    const result = await dialog.showSaveDialog(mainWindow!, {
      title: '导出全部数据',
      defaultPath: `课程哨兵数据-${new Date().toISOString().slice(0, 10)}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
    if (result.canceled || !result.filePath) return { saved: false }
    fs.writeFileSync(result.filePath, JSON.stringify(store.exportAll(), null, 2), 'utf8')
    return { saved: true, path: result.filePath }
  })

  handle('data:backup', async () => {
    const result = await dialog.showSaveDialog(mainWindow!, {
      title: '备份数据库文件',
      defaultPath: `coursesentry-backup-${new Date().toISOString().slice(0, 10)}.db`,
      filters: [{ name: 'SQLite 数据库', extensions: ['db'] }]
    })
    if (result.canceled || !result.filePath) return { saved: false }
    store.persistNow()
    fs.copyFileSync(path.join(app.getPath('userData'), 'coursesentry.db'), result.filePath)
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
    platform: `${process.platform} ${process.arch}`,
    promptVersion: readSettings().promptVersion
  }))

  handle('app:openDataDir', async () => {
    await shell.openPath(app.getPath('userData'))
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
      const { tasks } = store.listTasks()
      const nowMs = Date.now()
      for (const t of tasks) {
        if (t.status === 'done' || !t.due_at || notified.has(t.id)) continue
        const due = new Date(t.due_at).getTime()
        const diff = due - nowMs
        if (diff > 0 && diff < 24 * 3600 * 1000 && Notification.isSupported()) {
          notified.add(t.id)
          new Notification({
            title: `还有 ${Math.max(1, Math.round(diff / 3600000))} 小时：${t.title}`,
            body: `${t.course || '课程任务'} · ${t.due_at.replace('T', ' ')}`
          }).show()
        }
      }
    } catch (e) {
      console.error('[reminder]', e)
    }
  }
  setTimeout(check, 6000)
  setInterval(check, 5 * 60 * 1000)
}

app.whenReady().then(async () => {
  initSettings(dataDir)
  initAuth(dataDir)
  autoSignInIfUnlocked()
  await store.init(dataDir)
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

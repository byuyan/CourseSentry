import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import { createWorker } from 'tesseract.js'

let workerPromise: Promise<any> | null = null

function unpacked(p: string): string {
  return p.replace(/app\.asar(?!\.unpacked)/, 'app.asar.unpacked')
}

function resolveModuleDir(pkg: string): string {
  const candidates = [
    path.join(process.resourcesPath || '', 'app.asar.unpacked', 'node_modules', pkg),
    path.join(app.getAppPath(), 'node_modules', pkg),
    path.join(process.cwd(), 'node_modules', pkg)
  ]
  for (const c of candidates) {
    if (fs.existsSync(c)) return unpacked(c)
  }
  return unpacked(candidates[1])
}

function resolveCoreDir(tessDir: string): string {
  const candidates = [
    path.join(process.resourcesPath || '', 'tesseract-core'),
    path.join(tessDir, 'node_modules', 'tesseract.js-core'),
    resolveModuleDir('tesseract.js-core')
  ]
  for (const c of candidates) {
    if (c && fs.existsSync(path.join(c, 'tesseract-core-simd-lstm.wasm.js'))) return unpacked(c)
  }
  return unpacked(candidates[candidates.length - 1])
}

function tessdataDir(): string | null {
  const candidates = [
    path.join(process.resourcesPath || '', 'tessdata'),
    path.join(app.getAppPath(), 'resources', 'tessdata'),
    path.join(process.cwd(), 'resources', 'tessdata')
  ]
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, 'chi_sim.traineddata'))) return c
  }
  return null
}

async function getWorker(): Promise<any> {
  if (workerPromise) return workerPromise
  const langPath = tessdataDir()
  const tessDir = resolveModuleDir('tesseract.js')
  const coreDir = resolveCoreDir(tessDir)
  const workerPath = unpacked(
    path.join(tessDir, 'src', 'worker-script', 'node', 'index.js')
  )
  console.log('[ocr] langPath=', langPath, 'worker=', workerPath, fs.existsSync(workerPath), 'core=', coreDir, fs.existsSync(coreDir))
  const cacheDir = path.join(app.getPath('userData'), 'tess-cache')
  // Electron 里 tesseract.js 会把 langPath 当成 URL 去 fetch，所以先把语言包放进它自己的缓存目录，
  // 让它直接命中缓存、完全不走网络。
  try {
    fs.mkdirSync(cacheDir, { recursive: true })
    if (langPath) {
      const src = path.join(langPath, 'chi_sim.traineddata')
      const dst = path.join(cacheDir, 'chi_sim.traineddata')
      const needCopy = !fs.existsSync(dst) || fs.statSync(dst).size !== fs.statSync(src).size
      if (needCopy) fs.copyFileSync(src, dst)
    }
  } catch (e) {
    console.error('[ocr] cache seed failed', e)
  }

  const options: any = {
    workerPath,
    corePath: coreDir,
    cachePath: cacheDir,
    gzip: false,
    logger: (m: any) => {
      if (m && m.status && m.status !== 'recognizing text') console.log('[ocr]', m.status, m.progress)
    },
    errorHandler: (e: any) => console.error('[ocr] error', e)
  }
  if (langPath) options.langPath = langPath

  const loading = createWorker('chi_sim', 1, options).then(async (w: any) => {
    console.log('[ocr] worker ready')
    await w.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' })
    return w
  })
  const guard = new Promise((_, reject) =>
    setTimeout(() => reject(new Error('OCR 引擎初始化超时（60 秒）。可以改用「粘贴文本」，流程一样能走完。')), 60000)
  )
  workerPromise = Promise.race([loading, guard]).catch((e) => {
    workerPromise = null
    throw e
  })
  return workerPromise
}

/** 泰瑟拉克特对中文常把字拆开加空格，这里做一次清洗：汉字之间不留空格 */
function cleanText(raw: string): string {
  return raw
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/([\u4e00-\u9fa5]) (?=[\u4e00-\u9fa5])/g, '$1')
    .replace(/([\u4e00-\u9fa5]) (?=[，。；：！？、）】」』])/g, '$1')
    .replace(/([（【「『]) (?=[\u4e00-\u9fa5])/g, '$1')
    .split('\n')
    .map((l) => l.trim())
    .filter((l, i, arr) => l.length > 0 || (i > 0 && arr[i - 1].length > 0))
    .join('\n')
    .trim()
}

export interface OcrResult {
  text: string
  confidence: number
  ms: number
  lang: string
}

export async function recognizeImage(imageBuffer: Buffer): Promise<OcrResult> {
  const t0 = Date.now()
  const langPath = tessdataDir()
  if (!langPath) {
    throw new Error('OCR 语言包缺失（resources/tessdata/chi_sim.traineddata），请改用粘贴文本')
  }
  const worker = await getWorker()
  const recognizing = worker.recognize(imageBuffer)
  const guard = new Promise((_, reject) =>
    setTimeout(() => reject(new Error('OCR 识别超时（90 秒）。截图可能太大，可以裁剪后重试，或改用「粘贴文本」。')), 90000)
  )
  const result: any = await Promise.race([recognizing, guard])
  const text = cleanText(result?.data?.text || '')
  return {
    text,
    confidence: Math.round(result?.data?.confidence || 0),
    ms: Date.now() - t0,
    lang: 'chi_sim'
  }
}

export async function disposeOcr(): Promise<void> {
  if (!workerPromise) return
  try {
    const w = await workerPromise
    await w.terminate()
  } catch {
    /* ignore */
  }
  workerPromise = null
}

const path = require('path')
const os = require('os')
const { createWorker } = require('tesseract.js')

;(async () => {
  const t0 = Date.now()
  const worker = await createWorker('chi_sim', 1, {
    langPath: path.join(__dirname, '..', 'resources', 'tessdata'),
    gzip: false,
    cachePath: path.join(os.tmpdir(), 'cs-tess-cache'),
    workerPath: require.resolve('tesseract.js/src/worker-script/node/index.js'),
    corePath: path.dirname(require.resolve('tesseract.js')),
    logger: () => undefined
  })
  await worker.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' })
  const r = await worker.recognize(path.join(__dirname, '..', 'resources', 'samples', 'notice-sample.png'))
  console.log('=== OCR TEXT ===')
  console.log(r.data.text)
  console.log('=== CONF', r.data.confidence, 'MS', Date.now() - t0, '===')
  await worker.terminate()
})().catch((e) => {
  console.error('FAILED', e)
  process.exit(1)
})

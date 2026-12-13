const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')

app.disableHardwareAcceleration()

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 420,
    height: 760,
    show: false,
    useContentSize: true,
    webPreferences: { offscreen: true }
  })
  await win.loadFile(path.join(__dirname, '..', 'resources', 'samples', 'notice-wechat.html'))
  await new Promise((r) => setTimeout(r, 600))
  const img = await win.webContents.capturePage()
  const out = path.join(__dirname, '..', 'resources', 'samples', 'notice-sample.png')
  fs.writeFileSync(out, img.toPNG())
  const size = img.getSize()
  console.log('saved', out, size.width + 'x' + size.height)
  app.quit()
})

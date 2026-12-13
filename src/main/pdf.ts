import fs from 'node:fs'

/**
 * 只解析"文本型 PDF"。扫描件（图片型）抽不出文字，会返回空串，
 * 界面层负责提示用户改用粘贴文本或截图识别 —— 这是设计里明确写死的边界。
 */
export async function extractPdfText(filePath: string): Promise<{ text: string; pages: number }> {
  return extractPdfFromBuffer(fs.readFileSync(filePath))
}

export async function extractPdfFromBuffer(buffer: Buffer): Promise<{ text: string; pages: number }> {
  const pdfjs: any = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const data = new Uint8Array(buffer)
  const doc = await pdfjs.getDocument({
    data,
    useSystemFonts: false,
    isEvalSupported: false,
    disableFontFace: true
  }).promise

  const pages = Math.min(doc.numPages, 30)
  const chunks: string[] = []
  for (let i = 1; i <= pages; i++) {
    const page = await doc.getPage(i)
    const content = await page.getTextContent()
    const text = content.items
      .map((item: any) => (typeof item.str === 'string' ? item.str : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (text) chunks.push(text)
  }
  await doc.destroy()
  return { text: chunks.join('\n\n'), pages: doc.numPages }
}

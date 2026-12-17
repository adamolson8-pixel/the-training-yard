import { MAX_TRANSCRIPT } from '~~/lib/teamDocumentFiles.mjs'
import type { Worker } from 'tesseract.js'
import workerPath from 'tesseract.js/dist/worker.min.js?url'
import corePath from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

// Load the OCR model only when a scan needs it. Reuse one worker across a batch.
export function createDocumentReader() {
  let worker: Worker | undefined
  async function recognize(canvas: HTMLCanvasElement) {
    if (!worker) {
      const { createWorker, OEM } = await import('tesseract.js')
      worker = await new Promise<Worker>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('OCR setup timed out')), 45000)
        createWorker('eng', OEM.LSTM_ONLY, {
          workerPath, corePath, workerBlobURL: false, langPath: '/document-ocr', errorHandler: reject,
        }).then(resolve, reject).finally(() => clearTimeout(timeout))
      })
    }
    const { data } = await worker.recognize(canvas)
    const text = data.text.trim()
    return text && data.confidence < 65 ? '[Low confidence — check against original]\n' + text : text
  }

  const blank = '[No readable text — check original]'
  const failed = '[Transcription unavailable — check original]'
  async function read(file: File, progress: (label: string) => void) {
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')!
    progress('Reading document…')
    if (file.type !== 'application/pdf') {
      const image = await createImageBitmap(file)
      try {
        const scale = Math.min(2600 / Math.max(image.width, image.height), 2)
        canvas.width = Math.ceil(image.width * scale)
        canvas.height = Math.ceil(image.height * scale)
        context.fillStyle = 'white'
        context.fillRect(0, 0, canvas.width, canvas.height)
        context.drawImage(image, 0, 0, canvas.width, canvas.height)
        progress('Reading scan…')
        return (await recognize(canvas)) || blank
      } finally {
        image.close()
      }
    }

    const pdf = await import('pdfjs-dist')
    pdf.GlobalWorkerOptions.workerSrc = pdfWorker
    const task = pdf.getDocument({ data: new Uint8Array(await file.arrayBuffer()), useSystemFonts: true })
    let result = ''
    try {
      const doc = await task.promise
      for (let n = 1; n <= doc.numPages; n++) {
        progress('Reading page ' + n + ' of ' + doc.numPages + '…')
        let text = ''
        try {
          const page = await doc.getPage(n)
          const { items } = await page.getTextContent()
          text = items.map(item => 'str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '').join('').trim()
          // A page number, stamp or single header can sit over a full-page scan.
          if (text.replace(/\s/g, '').length < 45) {
            const bounds = page.getViewport({ scale: 1 })
            const viewport = page.getViewport({ scale: Math.min(3, 2600 / Math.max(bounds.width, bounds.height)) })
            canvas.width = Math.ceil(viewport.width)
            canvas.height = Math.ceil(viewport.height)
            await page.render({ canvas, canvasContext: context, viewport }).promise
            const scan = await recognize(canvas)
            if (scan.length > text.length) text = scan
          }
          page.cleanup()
        } catch { text = [text, failed].filter(Boolean).join('\n') }
        result += (doc.numPages > 1 ? '[Page ' + n + ']\n' : '') + (text || blank) + '\n\n'
        if (result.length > MAX_TRANSCRIPT) break
      }
      return result.trim()
    } finally { await task.destroy() }
  }

  return {
    async transcribe(file: File, progress: (label: string) => void) {
      try {
        const raw = (await read(file, progress)).replaceAll('\0', '')
        return raw.length <= MAX_TRANSCRIPT ? raw : raw.slice(0, MAX_TRANSCRIPT - 80) + '\n[Transcript truncated — check original]'
      } catch { return failed }
    },
    async close() { await worker?.terminate() },
  }
}

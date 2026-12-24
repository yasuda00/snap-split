import { DuitNowEmvSchema, maxQrDataUrlLength } from '#shared/schemas/room'

type NativeDetector = new (options: { formats: string[] }) => {
  detect(source: HTMLImageElement | HTMLCanvasElement): Promise<{ rawValue: string }[]>
}

function drawImage(context: CanvasRenderingContext2D, image: HTMLImageElement, maxSide: number, smooth: boolean) {
  const canvas = context.canvas
  const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight))
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
  context.imageSmoothingEnabled = smooth
  context.fillStyle = 'white'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
}

async function decodeDuitNowQrFromImage(image: HTMLImageElement, context: CanvasRenderingContext2D) {
  const maxSide = 2048
  const canvas = context.canvas
  const capped = Math.max(image.naturalWidth, image.naturalHeight) > maxSide
  if (capped) drawImage(context, image, maxSide, false)

  const browser = globalThis as typeof globalThis & { BarcodeDetector?: NativeDetector }
  if (browser.BarcodeDetector) {
    try {
      const detector = new browser.BarcodeDetector({ formats: ['qr_code'] })
      const codes = await detector.detect(capped ? canvas : image)
      for (const { rawValue } of codes) {
        const payload = DuitNowEmvSchema.safeParse(rawValue).data
        if (payload) return payload
      }
    } catch { /* Native QR detection is not available on every browser or OS. */ }
  }

  if (!capped) drawImage(context, image, maxSide, false)
  const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height)
  try {
    const worker = new Worker(new URL('./duitnow-qr.worker.ts', import.meta.url), { type: 'module' })
    try {
      return await new Promise<string | undefined>((resolve) => {
        worker.onmessage = event => resolve(DuitNowEmvSchema.safeParse(event.data).data)
        worker.onerror = worker.onmessageerror = () => resolve(undefined)
        worker.postMessage({ data, width, height }, [data.buffer])
      })
    } finally {
      worker.terminate()
    }
  } catch { /* Keep the uploaded preview if the browser cannot start the decoder. */ }
}

export async function prepareDuitNowQr(file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    throw new Error('Choose a PNG, JPG, or WebP image.')
  }
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) throw new Error('Could not prepare the QR image.')
    const payload = await decodeDuitNowQrFromImage(image, context)

    for (const size of [640, 480, 360, 270]) {
      drawImage(context, image, size, true)
      const dataUrl = canvas.toDataURL('image/webp', 0.85)
      if (!dataUrl.startsWith('data:image/webp;base64,')) break
      if (dataUrl.length <= maxQrDataUrlLength) return { dataUrl, payload }
    }
    throw new Error('Could not compress the QR image. Try a tightly cropped image of the code.')
  } finally {
    URL.revokeObjectURL(url)
  }
}

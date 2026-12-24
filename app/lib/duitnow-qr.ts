import { DuitNowEmvSchema, duitNowPayloadRejection, maxQrDataUrlLength } from '#shared/schemas/room'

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
  let native = 'unavailable'
  const nativeChecks = new Set<string>()
  if (browser.BarcodeDetector) {
    try {
      const detector = new browser.BarcodeDetector({ formats: ['qr_code'] })
      const codes = await detector.detect(capped ? canvas : image)
      for (const { rawValue } of codes) {
        const payload = DuitNowEmvSchema.safeParse(rawValue).data
        if (payload) return payload
        nativeChecks.add(duitNowPayloadRejection(rawValue) ?? 'validation-failed')
      }
      native = codes.length ? 'payload-rejected' : 'no-code-found'
    } catch {
      native = 'detector-error'
    }
  }

  if (!capped) drawImage(context, image, maxSide, false)
  const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height)
  const logFailure = (reason: string, checks?: string[]) => console.error('[duitnow-qr] decode failed', {
    reason, native, width, height, originalWidth: image.naturalWidth, originalHeight: image.naturalHeight,
    ...(checks?.length ? { checks } : {}),
    ...(nativeChecks.size ? { nativeChecks: [...nativeChecks] } : {}),
  })
  let workerStage = 'worker-start'
  try {
    const worker = new Worker(new URL('./duitnow-qr.worker.ts', import.meta.url), { type: 'module' })
    workerStage = 'worker-post'
    try {
      return await new Promise<string | undefined>((resolve) => {
        const fail = (reason: string, checks?: string[]) => {
          logFailure(reason, checks)
          resolve(undefined)
        }
        worker.onmessage = (event: MessageEvent<{ payload?: string, checks: string[] }>) => {
          const payload = DuitNowEmvSchema.safeParse(event.data?.payload).data
          if (payload) resolve(payload)
          else if (event.data?.checks?.length) fail('payload-rejected', event.data.checks)
          else if (event.data?.payload !== undefined) fail('payload-rejected', ['worker-result-invalid'])
          else fail('no-code-found')
        }
        worker.onerror = () => fail('worker-error')
        worker.onmessageerror = () => fail('worker-message-error')
        worker.postMessage({ data, width, height }, [data.buffer])
      })
    } finally {
      worker.terminate()
    }
  } catch {
    logFailure(workerStage)
  }
}

export async function prepareDuitNowQr(file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    throw new Error('Choose a PNG, JPG, or WebP image.')
  }
  const url = URL.createObjectURL(file)
  let stage = 'image-decode'
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    stage = 'canvas-setup'
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) throw new Error('Could not prepare the QR image.')
    stage = 'scan-setup'
    const payload = await decodeDuitNowQrFromImage(image, context)

    stage = 'preview-compression'
    for (const size of [640, 480, 360, 270]) {
      drawImage(context, image, size, true)
      const dataUrl = canvas.toDataURL('image/webp', 0.85)
      if (!dataUrl.startsWith('data:image/webp;base64,')) break
      if (dataUrl.length <= maxQrDataUrlLength) return { dataUrl, payload }
    }
    throw new Error('Could not compress the QR image. Try a tightly cropped image of the code.')
  } catch (error) {
    console.error('[duitnow-qr] image preparation failed', { stage })
    throw error
  } finally {
    URL.revokeObjectURL(url)
  }
}

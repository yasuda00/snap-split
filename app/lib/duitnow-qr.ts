import jsQR from 'jsqr'
import { DuitNowEmvSchema, maxQrDataUrlLength } from '#shared/schemas/room'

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

    let payload: string | undefined
    for (const size of [1200, 640, 480, 360, 270]) {
      const scale = Math.min(1, size / Math.max(image.naturalWidth, image.naturalHeight))
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
      context.fillStyle = 'white'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      if (!payload) {
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
        const decoded = jsQR(pixels.data, pixels.width, pixels.height)?.data
        const parsed = DuitNowEmvSchema.safeParse(decoded)
        if (parsed.success) payload = parsed.data
      }
      if (size > 640) continue
      const dataUrl = canvas.toDataURL('image/webp', 0.85)
      if (!dataUrl.startsWith('data:image/webp;base64,')) break
      if (dataUrl.length <= maxQrDataUrlLength && (payload || size === 270)) return { dataUrl, payload }
    }
    throw new Error('Could not compress the QR image. Try a tightly cropped image of the code.')
  } finally {
    URL.revokeObjectURL(url)
  }
}

export const receiptPhotoTypes = 'image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif'

export async function compressReceiptPhoto(file: File): Promise<Blob> {
  let url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    try {
      await image.decode()
    } catch (error) {
      const { isHeic, heicTo } = await import('heic-to/csp')
      if (!await isHeic(file)) throw error
      const jpeg = await heicTo({ blob: file, type: 'image/jpeg', quality: 0.92 })
      URL.revokeObjectURL(url)
      url = URL.createObjectURL(jpeg)
      image.src = url
      await image.decode()
    }

    const scale = Math.min(1, 1400 / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) throw new Error('Canvas unavailable')
    context.fillStyle = 'white'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', 0.8))
    if (blob?.type === 'image/webp') return blob
    const jpeg = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85))
    if (jpeg?.type !== 'image/jpeg') throw new Error('Receipt image encoding unavailable')
    return jpeg
  } finally {
    URL.revokeObjectURL(url)
  }
}

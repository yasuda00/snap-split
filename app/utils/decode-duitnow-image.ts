import jsQR from 'jsqr'
import { DuitNowEmvSchema, duitNowPayloadRejection } from '../../shared/schemas/room'

type QrImageData = Pick<ImageData, 'data' | 'width' | 'height'>
type OnRejected = (check: string) => void
function scan({ data, width, height }: QrImageData, onRejected?: OnRejected) {
  const decoded = jsQR(data, width, height, { inversionAttempts: 'attemptBoth' })?.data
  const payload = DuitNowEmvSchema.safeParse(decoded).data
  if (decoded !== undefined && !payload) onRejected?.(duitNowPayloadRejection(decoded) ?? 'validation-failed')
  return payload
}

function contrastThreshold(histogram: Uint32Array, count: number, sum: number) {
  let darkCount = 0
  let darkSum = 0
  let best = 0
  let threshold = 0
  // Otsu threshold: find the split with the greatest separation between the two classes.
  for (let level = 0; level < histogram.length; level++) {
    const frequency = histogram[level]!
    darkCount += frequency
    darkSum += level * frequency
    if (!darkCount) continue
    const lightCount = count - darkCount
    if (!lightCount) break
    const separation = darkSum / darkCount - (sum - darkSum) / lightCount
    const score = darkCount * lightCount * separation ** 2
    if (score > best) {
      best = score
      threshold = level
    }
  }
  return best ? threshold : undefined
}

function enhancePink(image: QrImageData, fraction: number): QrImageData | undefined {
  const cropWidth = Math.max(1, Math.floor(image.width * fraction))
  const cropHeight = Math.max(1, Math.floor(image.height * fraction))
  const left = Math.floor((image.width - cropWidth) / 2)
  const top = Math.floor((image.height - cropHeight) / 2)
  const contrast = new Uint16Array(cropWidth * cropHeight)
  const histogram = new Uint32Array(358)
  let sum = 0
  for (let y = 0; y < cropHeight; y++) {
    for (let x = 0; x < cropWidth; x++) {
      const offset = ((top + y) * image.width + left + x) * 4
      // Shift G − 0.4R into non-negative bins; red-heavy pink stays dark.
      const level = image.data[offset + 1]! + 102 - Math.round(0.4 * image.data[offset]!)
      contrast[y * cropWidth + x] = level
      histogram[level] = histogram[level]! + 1
      sum += level
    }
  }
  const threshold = contrastThreshold(histogram, contrast.length, sum)
  if (threshold === undefined) return

  const scale = fraction === 1 ? 1 : 1.5
  const width = Math.round(cropWidth * scale)
  const height = Math.round(cropHeight * scale)
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    const row = Math.floor(y / scale) * cropWidth
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4
      const value = contrast[row + Math.floor(x / scale)]! <= threshold ? 0 : 255
      data[offset] = data[offset + 1] = data[offset + 2] = value
      data[offset + 3] = 255
    }
  }
  return { data, width, height }
}

export function decodeDuitNowQrFromImageData(image: QrImageData, onRejected?: OnRejected): string | undefined {
  const raw = scan(image, onRejected)
  if (raw) return raw
  for (const fraction of [1, 0.75, 0.55]) {
    const enhanced = enhancePink(image, fraction)
    const decoded = enhanced && scan(enhanced, onRejected)
    if (decoded) return decoded
  }
}

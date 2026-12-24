import jsQR from 'jsqr'
import { encode } from 'uqr'
import { expect, it } from 'vitest'
import { decodeDuitNowQrFromImageData } from '../app/utils/decode-duitnow-image'
import { parseEmvQr } from '../shared/utils/duitnow-emv'

const emv = '0002010102112604000053034585802MY5904CAFE6304C45C'
const width = 1080
const height = 1920

function poster(payload: string, withDecoy = false) {
  const data = new Uint8ClampedArray(width * height * 4).fill(255)
  const { data: modules, size } = encode(payload, { border: 0 })
  const side = Math.round(width * 0.35)
  const left = (width - side) / 2
  const top = (height - side) / 2
  const pink = [0xED, 0x2E, 0x67]
  // Box blur across module boundaries, then deterministic block and pixel noise.
  for (let y = -2; y < side + 2; y++) {
    for (let x = -2; x < side + 2; x++) {
      let ink = 0
      for (const dy of [-2, 0, 2]) {
        for (const dx of [-2, 0, 2]) {
          if (modules[Math.floor((y + dy) * size / side)]?.[Math.floor((x + dx) * size / side)]) ink++
        }
      }
      const blockNoise = ((x >> 3) * 13 + (y >> 3) * 7 + 64) % 23 - 11
      const pixelNoise = (x * 9 + y * 17 + 64) % 17 - 8
      const offset = ((top + y) * width + left + x) * 4
      for (let channel = 0; channel < 3; channel++) {
        data[offset + channel] = 255 + (pink[channel]! - 255) * ink / 9 + blockNoise + pixelNoise
      }
    }
  }
  if (withDecoy) {
    const decoy = encode('https://example.com', { border: 0 })
    const scale = 8
    const left = (width - decoy.size * scale) / 2
    for (let y = 0; y < decoy.size * scale; y++) {
      for (let x = 0; x < decoy.size * scale; x++) {
        if (!decoy.data[Math.floor(y / scale)]?.[Math.floor(x / scale)]) continue
        const offset = ((36 + y) * width + left + x) * 4
        data.fill(0, offset, offset + 3)
      }
    }
  }
  return { data, width, height }
}

it('recovers the exact EMV payload from a blurred and noisy pink portrait poster', () => {
  const result = decodeDuitNowQrFromImageData(poster(emv))
  expect(result).toBe(emv)
  expect(parseEmvQr(result ?? '')).not.toBeNull()
})

it('recovers the centered payment QR when a header code wins the raw full-image scan', () => {
  const image = poster(emv, true)
  expect(jsQR(image.data, width, height, { inversionAttempts: 'attemptBoth' })?.data).toBe('https://example.com')
  expect(decodeDuitNowQrFromImageData(image)).toBe(emv)
})

it('rejects a decoded payload with an invalid EMV checksum', () => {
  expect(decodeDuitNowQrFromImageData(poster(emv.replace('C45C', 'C45D')))).toBeUndefined()
})

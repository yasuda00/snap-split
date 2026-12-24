import { expect, test } from '@playwright/test'
import { encode } from 'uqr'

test('keeps review responsive on a large miss and decodes a pink JPEG', async ({ page }) => {
  test.setTimeout(60_000)
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort())
  await page.addInitScript(() => Object.defineProperty(window, 'BarcodeDetector', { value: undefined }))
  await page.goto('/')
  const sample = page.getByRole('button', { name: /Try Sample/ })
  const picker = page.locator('input[type=file][accept*=webp]')
  await expect(async () => {
    if (await sample.isVisible()) await sample.click()
    await expect(picker).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 12000 })

  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 2304
    canvas.height = 2048
    const ctx = canvas.getContext('2d')!
    const image = ctx.createImageData(canvas.width, canvas.height)
    let seed = 1
    for (let i = 0; i < image.data.length; i += 4) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      image.data[i] = image.data[i + 1] = image.data[i + 2] = 220 + (seed >>> 28)
      image.data[i + 3] = 255
    }
    ctx.putImageData(image, 0, 0)
    return canvas.toDataURL('image/png').split(',')[1]!
  })

  await page.evaluate(() => {
    document.querySelector('input[type=file][accept*=webp]')!.addEventListener('change', () => {
      let previous = performance.now()
      let longestGap = 0
      function frame() {
        const now = performance.now()
        longestGap = Math.max(longestGap, now - previous)
        previous = now
        document.body.dataset.qrUploadFrameGapMs = String(longestGap)
        if (!document.querySelector('img[alt="Uploaded DuitNow QR preview"]')) requestAnimationFrame(frame)
        else document.body.dataset.qrUploadFramesDone = 'true'
      }
      requestAnimationFrame(frame)
    }, { capture: true, once: true })
  })
  const [worker, diagnostic] = await Promise.all([
    page.waitForEvent('worker'),
    page.waitForEvent('console', { predicate: message => message.type() === 'error' && message.text().startsWith('[duitnow-qr] decode failed'), timeout: 40_000 }),
    picker.setInputFiles({ name: 'noise.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') }),
  ])
  expect(worker.url()).toContain('duitnow-qr.worker')
  expect(await diagnostic.args()[1]?.jsonValue()).toEqual({
    reason: 'no-code-found', native: 'unavailable', width: 2304, height: 2048, originalWidth: 2304, originalHeight: 2048,
  })
  await expect(page.getByText('Could not read a MYR payment code.', { exact: false })).toBeVisible({ timeout: 40000 })
  await expect(page.getByAltText('Uploaded DuitNow QR preview')).toBeVisible()
  await expect(page.locator('body')).toHaveAttribute('data-qr-upload-frames-done', 'true')
  expect(Number(await page.locator('body').getAttribute('data-qr-upload-frame-gap-ms'))).toBeLessThan(1000)

  const payload = '0002010102112604000053034585802MY5904CAFE6304C45C'
  const jpg = await page.evaluate(({ data, size }) => {
    const canvas = document.createElement('canvas')
    canvas.width = 1080
    canvas.height = 1920
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = '#ED2E67'
    ctx.filter = 'blur(1.5px)'
    const moduleSize = 378 / size
    data.forEach((row, y) => row.forEach((dark, x) => {
      if (dark) ctx.fillRect(351 + x * moduleSize, 771 + y * moduleSize, moduleSize, moduleSize)
    }))
    return canvas.toDataURL('image/jpeg', 0.28).split(',')[1]!
  }, encode(payload, { border: 0 }))
  await picker.setInputFiles({ name: 'pink-poster.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpg, 'base64') })
  await page.getByLabel('Remember my DuitNow QR on this phone').check()
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('snap_host_payment_vault') ?? 'null')?.duitnowEmvPayload)).toBe(payload)
})

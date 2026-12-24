import { expect, test } from '@playwright/test'
import { encode } from 'uqr'

test('previews and remembers the uploaded DuitNow QR image', async ({ page }) => {
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort())
  await page.goto('/')
  const sample = page.getByRole('button', { name: /Try Sample/ })
  const picker = page.locator('input[type=file][accept*=webp]')
  await expect(async () => {
    if (await sample.isVisible()) await sample.click()
    await expect(picker).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 12000 })

  const png = await page.evaluate(({ data, size }) => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size * 8
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = '#ED2E67'
    data.forEach((row, y) => row.forEach((dark, x) => {
      if (dark) ctx.fillRect(x * 8, y * 8, 8, 8)
    }))
    return canvas.toDataURL('image/png').split(',')[1]!
  }, encode('SnapSplit test QR image', { border: 4 }))
  await picker.setInputFiles({ name: 'qr.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  const preview = page.getByAltText('Uploaded DuitNow QR preview')
  await expect(preview).toBeVisible()
  await expect(preview).toHaveAttribute('src', /^data:image\/webp;base64,UklGR/)
  const uploaded = await preview.getAttribute('src')
  await page.getByLabel('Remember my DuitNow QR on this phone').check()
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('snap_host_payment_vault') ?? 'null'))).toEqual({
    duitnowQrDataUrl: uploaded,
    duitnowIdLabel: null,
  })
})

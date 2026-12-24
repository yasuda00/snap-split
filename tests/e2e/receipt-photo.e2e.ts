import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'

const sampleReceipt = JSON.parse(readFileSync(new URL('../../app/lib/sample-receipt.json', import.meta.url), 'utf8'))

// Synthetic 80×48 receipt image encoded as HEIC with Pillow/pillow-heif.
const heic = Buffer.from('AAAAHGZ0eXBoZWljAAAAAG1pZjFoZWljbWlhZgAAAX1tZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAACJpbG9jAAAAAERAAAEAAQAAAAABoQABAAAAAAAAAdEAAAAjaWluZgAAAAAAAQAAABVpbmZlAgAAAAABAABodmMxAAAAAA5waXRtAAAAAAABAAAA/WlwcnAAAADdaXBjbwAAAHZodmNDAQNwAAAAkAAAAAAAHvAA/P34+AAADwNgAAEAGEABDAH//wNwAAADAJAAAAMAAAMAHroCQGEAAQAqQgEBA3AAAAMAkAAAAwAAAwAeoCiBBZbq5Ka5uAhoMCAAAAMDIAAAAwAhYgABAAZEAcFzwYkAAAATY29scm5jbHgAAQANAAaAAAAAFGlzcGUAAAAAAAAAUAAAAEAAAAAoY2xhcAAAAFAAAAABAAAAMAAAAAEAAAAAAAAAAv////AAAAACAAAAEHBpeGkAAAAAAwgICAAAABhpcG1hAAAAAAAAAAEAAQWBAgMFhAAAAdltZGF0AAABzSgBrxNCd9CAMia1sT6gAk6eDWgkfyluZinIi+AzfC6wb0r9MnfCwbFXSzw9+j25TNoIWQACv6YDegxup4LSHj+6JDGYEwjMFu/+MqRq5Z5dHNktN3UNc5/cqUrzZ7ALRL1915i2/q/PGCLcmD1XAaa/qKOV2jo5tA0U9gPpbAsRPAj9zYYfN3GYhId4TjLEqyOuU/z1wxoQUXSlLZXjeOqlXMSm1zX3qQAmL2qQz+1w5dBiSD12FGsene0nnLneGRvGYoqlJa1DZQrvlNb9FBLlE3IoKYkxhwsI1NOp6GWU1oCMZZhtdaLpIMkYzTJUx95sIslgfTW+2ND+ywCbrbKRY3A6AP9S2+S/jvoXvbFeP9muVx01Y8V6PQXK7IAhheY1Ql/B6vwsXtR/XhMf05HWjUdESYGlYwx/X1n/E7CgkHJowcylQietlZZSRiKja3zHPYrKF07BEW+U1PG9sMKowSsd1+SvIei0T9QKoLwBjVnnNNEZsRijw+kG6M5AnHP/+JRMFbdfdbaWZK5f+hFj8kz/Zl7VIC+qtonR5gCEwquJ8TZbW6D/V7V19FZa9ET2rwHhD9l1pBSejolPf/KLPNKX6cLtsuHwiWJA', 'base64')

test('opens an HEIC receipt and uploads a WebP to scan', async ({ page }) => {
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort())
  await page.route('**/api/receipt/parse', async route => {
    const request = route.request()
    const body = await new Response(new Uint8Array(request.postDataBuffer()!), {
      headers: { 'Content-Type': request.headers()['content-type']! },
    }).formData()
    const image = body.get('image') as File
    expect(image.type).toBe('image/webp')
    const bytes = Buffer.from(await image.arrayBuffer())
    expect(bytes.toString('ascii', 0, 4)).toBe('RIFF')
    expect(bytes.toString('ascii', 8, 12)).toBe('WEBP')
    await route.fulfill({ json: { receipt: sampleReceipt, checksumMatch: true } })
  })
  await page.goto('/')
  const upload = page.getByRole('button', { name: 'Upload photo', exact: true })
  const file = { name: 'IMG_0001.HEIC', mimeType: 'image/heic', buffer: heic }
  await expect(async () => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 1000 }), upload.click()])
    await chooser.setFiles(file)
  }).toPass({ timeout: 12000 })
  await expect(page).toHaveURL(/\/review$/)
})

import { createApp, toWebHandler } from 'h3'
import { beforeEach, expect, test, vi } from 'vitest'
import parse from '../server/api/receipt/parse.post'
import sampleReceipt from '../app/lib/sample-receipt.json'
import { ParsedReceiptSchema } from '../shared/schemas/receipt'
import { receiptChecksumMatches } from '../shared/utils/receipt-checksum'

const { generateContent, limit, slidingWindow } = vi.hoisted(() => ({
  generateContent: vi.fn(), limit: vi.fn(), slidingWindow: vi.fn(),
}))
vi.mock('@google/genai', () => ({ GoogleGenAI: class { models = { generateContent } } }))
vi.mock('@upstash/redis', () => ({ Redis: class {} }))
vi.mock('@upstash/ratelimit', () => ({ Ratelimit: class {
  static slidingWindow = slidingWindow
  limit = limit
} }))

const app = createApp({ onError: () => {} })
app.use('/api/receipt/parse', parse)
const handle = toWebHandler(app)
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jV1sAAAAASUVORK5CYII='
const receipt = {
  items: [{ id: 'tea', name: 'Teh Ais', qty: 2, priceCents: 640 }],
  taxCents: 38, serviceChargeCents: 50, roundingCents: -3, discountCents: 25, grandTotalCents: 700,
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('useRuntimeConfig', () => ({
    geminiApiKey: 'fixture', geminiModel: 'gemini-fixture',
    upstashRedisRestUrl: 'https://fixture.invalid', upstashRedisRestToken: 'fixture',
  }))
  limit.mockResolvedValue({ success: true })
  generateContent.mockResolvedValue({ text: JSON.stringify(receipt) })
})

function post(body: BodyInit = JSON.stringify({ imageBase64: png, mimeType: 'image/png' })) {
  return handle(new Request('http://localhost/api/receipt/parse', {
    method: 'POST', body,
    headers: typeof body === 'string' ? { 'content-type': 'application/json' } : undefined,
  }))
}

test('sends an inline multipart image to Flash and checks line totals without multiplying by qty', async () => {
  const body = new FormData()
  body.set('image', new Blob([Buffer.from(png, 'base64')], { type: 'image/png' }), 'receipt.png')
  const res = await post(body)
  expect(res.status).toBe(200)
  expect(await res.json()).toEqual({ receipt, checksumMatch: true })
  expect(slidingWindow).toHaveBeenCalledWith(5, '1 h')
  expect(generateContent).toHaveBeenCalledWith(expect.objectContaining({
    model: 'gemini-fixture', contents: expect.arrayContaining([{ inlineData: { data: png, mimeType: 'image/png' } }]),
    config: expect.objectContaining({ responseMimeType: 'application/json', responseJsonSchema: expect.any(Object) }),
  }))
})

test('accepts base64 JSON and preserves a mismatched printed total for review', async () => {
  const mismatch = { ...receipt, grandTotalCents: 701 }
  generateContent.mockResolvedValueOnce({ text: JSON.stringify(mismatch) })
  expect(await (await post()).json()).toEqual({ receipt: mismatch, checksumMatch: false })
})

test('returns 429 with sample guidance and does not call Gemini when limited', async () => {
  limit.mockResolvedValueOnce({ success: false, reset: Date.now() + 60_000 })
  const res = await post()
  expect(res.status).toBe(429)
  expect(res.headers.get('retry-after')).toBe('60')
  expect(await res.json()).toMatchObject({ data: { code: 'RECEIPT_RATE_LIMITED' } })
  expect(generateContent).not.toHaveBeenCalled()
})

test('does not scan when the rate-limit check times out', async () => {
  limit.mockResolvedValueOnce({ success: true, reason: 'timeout' })
  expect((await post()).status).toBe(503)
  expect(generateContent).not.toHaveBeenCalled()
})

test('rejects invalid uploads before calling Gemini', async () => {
  expect((await post(JSON.stringify({ imageBase64: 'bm90IGEgcG5n', mimeType: 'image/png' }))).status).toBe(400)
  expect(generateContent).not.toHaveBeenCalled()
})

test('the bundled Pelita receipt validates and balances to its printed total', () => {
  const sample = ParsedReceiptSchema.parse(sampleReceipt)
  expect(sample.grandTotalCents).toBe(3435)
  expect(receiptChecksumMatches(sample)).toBe(true)
})

test('rejects model output with fractional sen', async () => {
  generateContent.mockResolvedValueOnce({ text: JSON.stringify({ ...receipt, grandTotalCents: 700.5 }) })
  expect((await post()).status).toBe(422)
})

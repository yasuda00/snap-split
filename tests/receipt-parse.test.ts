import { ApiError } from '@google/genai'
import { createApp, toWebHandler } from 'h3'
import { beforeEach, expect, test, vi } from 'vitest'
import parse from '../server/api/receipt/parse.post'
import sampleReceipt from '../app/lib/sample-receipt.json'
import { ParsedReceiptSchema } from '../shared/schemas/receipt'
import { receiptChecksumMatches } from '../shared/utils/receipt-checksum'

const { generateContent } = vi.hoisted(() => ({ generateContent: vi.fn() }))
vi.mock('@google/genai', async (importOriginal) => ({
  ApiError: (await importOriginal<typeof import('@google/genai')>()).ApiError,
  GoogleGenAI: class { models = { generateContent } },
}))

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
  }))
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

test('allows more than five scans without Redis configuration', async () => {
  for (let scan = 0; scan < 6; scan++) expect((await post()).status).toBe(200)
  expect(generateContent).toHaveBeenCalledTimes(6)
})

test.each([
  { error: new ApiError({ status: 429, message: 'private upstream details' }), details: { status: 429 } },
  { error: new Error('private upstream details'), details: { reason: 'no_http_status' } },
])('logs only safe Gemini failure metadata and preserves the scan fallback', async ({ error, details }) => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    generateContent.mockRejectedValueOnce(error)
    const response = await post()
    expect(response.status).toBe(503)
    const body = await response.text()
    expect(JSON.parse(body).data).toEqual({ code: 'RECEIPT_SCAN_UNAVAILABLE' })
    expect(body).not.toContain('private upstream details')
    expect(warn.mock.calls).toEqual([['[receipt-scan] Gemini generateContent failed', details]])
  } finally {
    warn.mockRestore()
  }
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

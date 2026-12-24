import { createApp, createRouter, toWebHandler } from 'h3'
import { beforeEach, expect, test, vi } from 'vitest'
import verify from '../server/api/rooms/[slug]/verify-slip.post'

const { generateContent, evalQuota, broadcastEvent } = vi.hoisted(() => ({
  generateContent: vi.fn(), evalQuota: vi.fn(), broadcastEvent: vi.fn(),
}))
vi.mock('@google/genai', () => ({ GoogleGenAI: class { models = { generateContent } } }))
vi.mock('@upstash/redis', () => ({ Redis: class { eval = evalQuota } }))
vi.mock('@liveblocks/node', () => ({ Liveblocks: class { broadcastEvent = broadcastEvent } }))

const dbFetch = vi.fn<typeof fetch>()
const app = createApp({ onError: () => {} })
app.use(createRouter().post('/api/rooms/:slug/verify-slip', verify))
const handle = toWebHandler(app)
const guestId = '0bf476b4-f85d-4f24-8ce4-b34097882abc'
const paymentToken = '5f65bb61-aaaa-4fed-a89a-bbb8af2f0aa8'
const valid = { isBankTransferReceipt: true, isSuccessful: true, currency: 'MYR', amountPaidCents: 759, referenceId: '  ｒｅｆ - 1234  ' }
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jV1sAAAAASUVORK5CYII='

function rows(...values: unknown[][]) {
  return Response.json({ fields: values[0]?.map(() => ({ dataTypeID: 25 })) ?? [], rows: values, rowCount: values.length })
}
function post() {
  const body = new FormData()
  body.set('image', new Blob([Buffer.from(png, 'base64')], { type: 'image/png' }), 'slip.png')
  return handle(new Request('http://localhost/api/rooms/abc123/verify-slip', {
    method: 'POST', body, headers: { 'x-guest-id': guestId, authorization: `Bearer ${paymentToken}` },
  }))
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('DATABASE_URL', 'postgresql://fixture:fixture@fixture.invalid/neondb')
  vi.stubGlobal('fetch', dbFetch)
  vi.stubGlobal('useRuntimeConfig', () => ({
    geminiApiKey: 'fixture', geminiModel: 'gemini-fixture', liveblocksSecretKey: 'fixture',
    upstashRedisRestUrl: 'https://fixture.invalid', upstashRedisRestToken: 'fixture',
  }))
  evalQuota.mockResolvedValue(0)
  generateContent.mockResolvedValue({ text: JSON.stringify(valid) })
  dbFetch.mockResolvedValueOnce(rows(['b63e63f7-2c22-4fd3-a9f1-febe3670ad21', 759, 'unpaid']))
})

test('saves only the normalized reference hash and its tail, then broadcasts', async () => {
  dbFetch.mockResolvedValueOnce(rows(['1234']))
  const res = await post()
  expect(res.status).toBe(200)
  expect(await res.json()).toEqual({ status: 'paid', paymentRefTail: '1234' })
  expect(evalQuota).toHaveBeenCalledWith(expect.any(String), [expect.stringMatching(/^snapsplit:verify-slip:log:/)], [3_600_000, 8, expect.any(String)])
  expect(generateContent).toHaveBeenCalledWith(expect.objectContaining({
    contents: expect.arrayContaining([{ inlineData: { data: png, mimeType: 'image/png' } }]),
    config: expect.objectContaining({ responseMimeType: 'application/json', responseJsonSchema: expect.any(Object) }),
  }))
  const lookup = JSON.parse(String(dbFetch.mock.calls[0]?.[1]?.body))
  expect(lookup.query).toMatch(/join "room_guests".*"payment_token_hash"/s)
  const write = JSON.parse(String(dbFetch.mock.calls[1]?.[1]?.body))
  expect(write.query).toMatch(/update "participant_shares".*where.*"status"/s)
  expect(write.params.slice(0, 3)).toEqual(['paid', '1234', '02dec2600115479cd54c1ad36702029a23a2c8b31f8849b9496e02d94f008bb9'])
  expect(broadcastEvent).toHaveBeenCalledWith('split:abc123', { type: 'PAYMENT_STATUS_CHANGED' }, { signal: expect.any(AbortSignal) })
})

test.each([
  [{ isBankTransferReceipt: false }, 'SLIP_NOT_TRANSFER'],
  [{ isSuccessful: false }, 'SLIP_NOT_SUCCESSFUL'],
  [{ amountPaidCents: 760 }, 'SLIP_WRONG_AMOUNT'],
  [{ amountPaidCents: 759.1 }, 'SLIP_UNREADABLE'],
  [{ currency: 'SGD' }, 'SLIP_WRONG_CURRENCY'],
  [{ referenceId: null }, 'SLIP_NO_REFERENCE'],
  [{ referenceId: '  ' }, 'SLIP_NO_REFERENCE'],
  [{ referenceId: '1234' }, 'SLIP_NO_REFERENCE'],
])('rejects invalid Gemini fields %j without writing', async (patch, code) => {
  generateContent.mockResolvedValueOnce({ text: JSON.stringify({ ...valid, ...patch }) })
  const res = await post()
  expect(res.status).toBe(422)
  expect(await res.json()).toMatchObject({ data: { code } })
  expect(dbFetch).toHaveBeenCalledTimes(1)
  expect(broadcastEvent).not.toHaveBeenCalled()
})

test('rejects a reference already stored for another share via the unique constraint', async () => {
  dbFetch.mockResolvedValueOnce(Response.json({ message: 'private database details', code: '23505', constraint: 'participant_shares_payment_ref_hash_unique' }, { status: 400 }))
  const res = await post()
  expect(res.status).toBe(409)
  expect(await res.json()).toMatchObject({ data: { code: 'SLIP_ALREADY_USED' } })
  expect(broadcastEvent).not.toHaveBeenCalled()
})

test('rejects a concurrent update of the same share without broadcasting again', async () => {
  dbFetch.mockResolvedValueOnce(rows())
  expect((await post()).status).toBe(409)
  expect(broadcastEvent).not.toHaveBeenCalled()
})

test('rejects a share not owned by this browser before sending any image to Gemini', async () => {
  dbFetch.mockReset().mockResolvedValueOnce(rows())
  expect((await post()).status).toBe(403)
  expect(generateContent).not.toHaveBeenCalled()
})

test('rate-limits before querying the database or calling Gemini', async () => {
  evalQuota.mockResolvedValueOnce(59_001)
  const res = await post()
  expect(res.status).toBe(429)
  expect(res.headers.get('retry-after')).toBe('60')
  expect(dbFetch).not.toHaveBeenCalled()
  expect(generateContent).not.toHaveBeenCalled()
})

test('fails closed if the quota service returns an invalid result', async () => {
  evalQuota.mockResolvedValueOnce(null)
  expect((await post()).status).toBe(503)
  expect(dbFetch).not.toHaveBeenCalled()
  expect(generateContent).not.toHaveBeenCalled()
})

test('reports the committed payment even if the broadcast fails', async () => {
  dbFetch.mockResolvedValueOnce(rows(['1234']))
  broadcastEvent.mockRejectedValueOnce(new Error('private Liveblocks error'))
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    expect((await post()).status).toBe(200)
    expect(warn).toHaveBeenCalledWith('Liveblocks payment status broadcast failed')
  } finally { warn.mockRestore() }
})

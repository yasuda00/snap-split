import { createHash } from 'node:crypto'
import { createApp, createRouter, toWebHandler } from 'h3'
import { beforeEach, expect, test, vi } from 'vitest'
import settle from '../server/api/rooms/[slug]/settle.post'
import paid from '../server/api/rooms/[slug]/paid.patch'

const provider = vi.fn<typeof fetch>()
const app = createApp({ onError: () => {} })
app.use(createRouter().post('/api/rooms/:slug/settle', settle).patch('/api/rooms/:slug/paid', paid))
const handle = toWebHandler(app)
const host = 'fixture-host'
const hash = (value: string) => createHash('sha256').update(value).digest('hex')
const slug = 'abc123'
const roomId = 'b63e63f7-2c22-4fd3-a9f1-febe3670ad21'
const dish = '42ea8571-5b6f-4ef5-9c5e-992e99379dec'
const tea = '9caa4243-1f49-45f8-a429-66c747a42ab7'
const lin = '0bf476b4-f85d-4f24-8ce4-b34097882abc'
const mel = '35b30db7-cbbe-4cf6-98de-fdceade61155'
const token = '5f65bb61-aaaa-4fed-a89a-bbb8af2f0aa8'
const body = {
  participants: [{ guestId: lin, nickname: 'Lin', paymentTokenHash: hash(token) }, { guestId: mel, nickname: 'Mel' }],
  claims: { [dish]: [lin] },
}

function rows(...values: unknown[][]) {
  return Response.json({ fields: values[0]?.map(() => ({ dataTypeID: 25 })) ?? [], rows: values, rowCount: values.length })
}
function room(status = 'open', currency = 'MYR') {
  provider.mockResolvedValueOnce(rows([roomId, currency, 10, 0, 0, 0, 1011, hash(host), status]))
}
function items() {
  provider.mockResolvedValueOnce(rows([dish, roomId, 'Rice', 500, 0], [tea, roomId, 'Tea', 501, 1]))
}
function request(method: string, action: string, payload: unknown, cookie = host) {
  return handle(new Request(`https://localhost/api/rooms/${slug}/${action}`, {
    method, body: JSON.stringify(payload), headers: { 'content-type': 'application/json', cookie: `host_token_${slug}=${cookie}` },
  }))
}
function query(index: number) {
  return JSON.parse(String(provider.mock.calls[index]?.[1]?.body))
}

beforeEach(() => {
  vi.stubEnv('DATABASE_URL', 'postgresql://fixture:fixture@fixture.invalid/neondb')
  vi.stubGlobal('fetch', provider)
  vi.stubGlobal('useRuntimeConfig', () => ({ liveblocksSecretKey: '' }))
  provider.mockReset().mockRejectedValue(new Error('Unexpected provider request'))
})

test('a wrong host cookie cannot settle, and a host replay cannot overwrite the snapshot', async () => {
  room()
  expect((await request('POST', 'settle', body, 'wrong')).status).toBe(403)
  room('settled')
  expect(await (await request('POST', 'settle', body)).json()).toEqual({ status: 'settled' })
  expect(provider).toHaveBeenCalledTimes(2)
})

test('unclaimed items require confirmation and claims must belong to the room', async () => {
  room(); items()
  expect((await request('POST', 'settle', body)).status).toBe(409)
  room(); items()
  expect((await request('POST', 'settle', { ...body, claims: { [lin]: [mel] } })).status).toBe(400)
  expect(provider).toHaveBeenCalledTimes(4)
})

test('settles against saved prices, allocates every sen, and saves an itemized snapshot', async () => {
  room(); items()
  provider.mockResolvedValueOnce(rows())
  const res = await request('POST', 'settle', { ...body, splitUnclaimed: true, taxCents: 5000 })
  expect(res.status).toBe(200)
  const write = query(2)
  expect(write.query).toMatch(/update rooms .*status = 'open'.*returning id/s)
  expect(write.query).toContain('insert into participant_shares')
  expect(JSON.parse(write.params[1])).toEqual([
    { guestId: lin, nickname: 'Lin', subtotalCents: 751, extraCents: 8, totalCents: 759, paymentCents: 759, lines: [
      { itemId: dish, name: 'Rice', cents: 500 }, { itemId: tea, name: 'Tea', cents: 251 },
    ] },
    { guestId: mel, nickname: 'Mel', subtotalCents: 250, extraCents: 2, totalCents: 252, paymentCents: 252, lines: [
      { itemId: tea, name: 'Tea', cents: 250 },
    ] },
  ])
})

test('foreign room saves an MYR conversion and does not settle when the rate is unavailable', async () => {
  room('open', 'SGD'); items()
  provider.mockResolvedValueOnce(Response.json({ rates: { MYR: 3.5 } }))
  provider.mockResolvedValueOnce(rows())
  expect((await request('POST', 'settle', { ...body, splitUnclaimed: true })).status).toBe(200)
  expect(String(provider.mock.calls[2]?.[0])).toBe('https://api.frankfurter.dev/v1/latest?base=SGD&symbols=MYR')
  expect(JSON.parse(query(3).params[1]).map((share: { paymentCents: number }) => share.paymentCents)).toEqual([2657, 882])
  room('open', 'SGD'); items()
  provider.mockResolvedValueOnce(Response.json({ rates: {} }))
  expect((await request('POST', 'settle', { ...body, splitUnclaimed: true })).status).toBe(503)
  expect(provider).toHaveBeenCalledTimes(7)
})

test('a participant can mark and unmark paid using only their own token', async () => {
  provider.mockResolvedValueOnce(rows([roomId, 'settled'])).mockResolvedValueOnce(rows()).mockResolvedValueOnce(rows())
  expect((await request('PATCH', 'paid', { guestId: mel, paymentToken: token, paid: true })).status).toBe(403)
  expect(query(1).params).toEqual(['true', roomId, mel, roomId, mel, hash(token), 'true'])
  for (const value of [true, false]) {
    provider.mockResolvedValueOnce(rows([roomId, 'settled']))
    provider.mockResolvedValueOnce(Response.json({ fields: [25, 16, 25, 20].map(dataTypeID => ({ dataTypeID })), rows: [[lin, value ? 't' : 'f', 'Lin', '759']], rowCount: 1 }))
    const res = await request('PATCH', 'paid', { guestId: lin, paymentToken: token, paid: value })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ guestId: lin, paid: value })
  }
})

test('a newly saved payment broadcasts the saved amount once, and a delivery failure does not undo payment', async () => {
  vi.stubGlobal('useRuntimeConfig', () => ({ liveblocksSecretKey: 'sk_test_fixture' }))
  const payload = { guestId: lin, paymentToken: token, paid: true, nickname: 'Fake', amountCents: 1 }
  const paidRow = (details: boolean) => Response.json({
    fields: (details ? [25, 16, 25, 20] : [25, 16]).map(dataTypeID => ({ dataTypeID })),
    rows: [details ? [lin, 't', 'Lin', '759'] : [lin, 't']], rowCount: 1,
  })
  provider.mockResolvedValueOnce(rows([roomId, 'settled'])).mockResolvedValueOnce(paidRow(true))
    .mockRejectedValueOnce(new Error('Liveblocks unavailable'))
  const result = await request('PATCH', 'paid', payload)
  expect(await result.json()).toEqual({ guestId: lin, paid: true })
  expect(String(provider.mock.calls[2]?.[0])).toContain('/broadcast-event')
  expect(query(2)).toEqual({ type: 'FRIEND_PAID', nickname: 'Lin', amountCents: 759 })

  provider.mockResolvedValueOnce(rows([roomId, 'settled'])).mockResolvedValueOnce(rows()).mockResolvedValueOnce(paidRow(false))
  expect(await (await request('PATCH', 'paid', payload)).json()).toEqual({ guestId: lin, paid: true })
  expect(provider).toHaveBeenCalledTimes(6)
})

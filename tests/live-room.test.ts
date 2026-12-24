import { createHash } from 'node:crypto'
import { createApp, createRouter, toWebHandler } from 'h3'
import { beforeEach, expect, test, vi } from 'vitest'
import loadRoom from '../server/api/rooms/[slug].get'
import auth from '../server/api/liveblocks-auth.post'

const fetchFixture = vi.fn<typeof fetch>()
const app = createApp({ onError: () => {} })
app.use(createRouter().get('/api/rooms/:slug', loadRoom).post('/api/liveblocks-auth', auth))
const handle = toWebHandler(app)
const slug = 'abc123'
const hostToken = 'host-cookie-fixture'
const paymentToken = '5f65bb61-aaaa-4fed-a89a-bbb8af2f0aa8'
const profile = { guestId: '75afeab0-377b-4ebd-bcb2-5cb78307a680', nickname: 'Lin', color: '#0f766e' }

function neonRows(...rows: unknown[][]) {
  return Response.json({ fields: rows[0]?.map(() => ({ dataTypeID: 25 })) ?? [], rows, rowCount: rows.length })
}

beforeEach(() => {
  vi.stubEnv('DATABASE_URL', 'postgresql://fixture:fixture@fixture.invalid/neondb')
  vi.stubGlobal('useRuntimeConfig', () => ({ liveblocksSecretKey: 'sk_test_fixture' }))
  vi.stubGlobal('fetch', fetchFixture)
  fetchFixture.mockReset().mockRejectedValue(new Error('Unexpected provider request'))
})

function authorize(cookie?: string, phase?: 'settled') {
  return handle(new Request('https://localhost/api/liveblocks-auth', {
    method: 'POST', headers: { 'content-type': 'application/json', ...(cookie && { cookie }) },
    body: JSON.stringify({ roomSlug: slug, ...profile, paymentToken, isHost: true, phase }),
  }))
}

test.each([['matching', `host_token_${slug}=${hostToken}`, true], ['missing', undefined, false],
  ['other room', `host_token_other1=${hostToken}`, false], ['incorrect', `host_token_${slug}=wrong`, false]] as const)(
  '%s cookie: authorizes only this room and derives host status on the server', async (_, cookie, isHost) => {
    fetchFixture.mockResolvedValueOnce(neonRows([createHash('sha256').update(hostToken).digest('hex'), 'open', 'room-id']))
    fetchFixture.mockResolvedValueOnce(neonRows([profile.guestId]))
    fetchFixture.mockResolvedValueOnce(Response.json({ token: 'fixture-token' }))
    const res = await authorize(cookie)
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toEqual({ token: 'fixture-token' })
    expect(JSON.parse(String(fetchFixture.mock.calls[2]?.[1]?.body))).toEqual({
      userId: profile.guestId, userInfo: { nickname: profile.nickname, color: profile.color, isHost },
      permissions: { [`split:${slug}`]: ['*:write'] },
    })
  },
)

test('a mismatched guest credential cannot overwrite the binding or authorize Liveblocks', async () => {
  fetchFixture.mockResolvedValueOnce(neonRows(['hash', 'open', 'room-id']))
  fetchFixture.mockResolvedValueOnce(neonRows())
  expect((await authorize()).status).toBe(403)
  expect(fetchFixture).toHaveBeenCalledTimes(2)
})

test('settled room loads payment details and rejects claim-writing sessions', async () => {
  fetchFixture.mockResolvedValueOnce(neonRows(['room-id', 'Cafe', 'MYR', 1212, 15, 0, 0, -3, 'settled', 'data:image/webp;base64,fixture']))
  fetchFixture.mockResolvedValueOnce(neonRows(['dish-id', 'Tea', 1200]))
  fetchFixture.mockResolvedValueOnce(neonRows())
  const res = await handle(new Request(`https://localhost/api/rooms/${slug}`))
  expect(res.status).toBe(200)
  expect(await res.json()).toMatchObject({ status: 'settled', duitnowQrDataUrl: 'data:image/webp;base64,fixture', shares: [] })
  fetchFixture.mockResolvedValueOnce(neonRows(['hash', 'settled']))
  expect((await authorize()).status).toBe(409)
  expect(fetchFixture).toHaveBeenCalledTimes(4)
})

test('settled room grants presence but not Storage writes only to returning guests', async () => {
  fetchFixture.mockResolvedValueOnce(neonRows(['hash', 'settled', 'room-id']))
  fetchFixture.mockResolvedValueOnce(neonRows())
  expect((await authorize(undefined, 'settled')).status).toBe(403)
  fetchFixture.mockResolvedValueOnce(neonRows(['hash', 'settled', 'room-id']))
  fetchFixture.mockResolvedValueOnce(neonRows([profile.guestId]))
  fetchFixture.mockResolvedValueOnce(Response.json({ token: 'fixture-token' }))
  expect((await authorize(undefined, 'settled')).status).toBe(200)
  expect(JSON.parse(String(fetchFixture.mock.calls[4]?.[1]?.body)).permissions).toEqual({
    [`split:${slug}`]: ['*:read', 'room:presence:write'],
  })
})

test('unknown room does not authorize or look up items', async () => {
  fetchFixture.mockImplementation(async () => neonRows())
  expect((await authorize()).status).toBe(404)
  expect((await handle(new Request(`https://localhost/api/rooms/${slug}`))).status).toBe(404)
  expect(fetchFixture).toHaveBeenCalledTimes(2)
})

test('loads the receipt adjustments and ordered claimable items without host credentials', async () => {
  fetchFixture.mockResolvedValueOnce(neonRows(['room-id', 'Cafe', 'MYR', 1212, 15, 0, 0, -3, 'open']))
  fetchFixture.mockResolvedValueOnce(neonRows(['dish-id', 'Tea', 1200]))
  const res = await handle(new Request(`https://localhost/api/rooms/${slug}`))
  expect(res.status).toBe(200)
  expect(await res.json()).toEqual({
    merchantName: 'Cafe', currency: 'MYR', grandTotalCents: 1212, taxCents: 15,
    serviceChargeCents: 0, discountCents: 0, roundingCents: -3, status: 'open',
    items: [{ id: 'dish-id', name: 'Tea', priceCents: 1200, qty: 1 }],
  })
  const query = JSON.parse(String(fetchFixture.mock.calls[1]?.[1]?.body))
  expect(query.query).toContain('order by "room_items"."sort_order"')
  expect(query.params).toEqual(['room-id'])
})

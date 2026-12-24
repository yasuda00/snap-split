import { createHash } from 'node:crypto'
import { createApp, toWebHandler } from 'h3'
import { beforeEach, expect, test, vi } from 'vitest'
import createRoom from '../server/api/rooms/index.post'

const fetchFixture = vi.fn<typeof fetch>()
const app = createApp({ onError: () => {} })
app.use('/api/rooms', createRoom)
const handle = toWebHandler(app)
const payload = {
  merchantName: 'Test cafe', currency: 'SGD', taxCents: 10, discountCents: 3,
  items: [{ id: 'tea', name: 'Tea', qty: 2, priceCents: 501 }],
}

beforeEach(() => {
  vi.stubEnv('DATABASE_URL', 'postgresql://fixture:fixture@fixture.invalid/neondb')
  vi.stubGlobal('fetch', fetchFixture)
  fetchFixture.mockReset().mockImplementation(async () => Response.json({ results: [
    { fields: [], rows: [], rowCount: 1 }, { fields: [], rows: [], rowCount: 2 },
  ] }))
})

function post(body: object) {
  return handle(new Request('https://localhost/api/rooms', {
    method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' },
  }))
}

test('creates a room and its expanded items in one Neon batch, returning only the slug', async () => {
  const res = await post({ ...payload, grandTotalCents: 1 })
  expect(res.status).toBe(200)
  const { slug } = await res.clone().json()
  expect(await res.json()).toEqual({ slug })
  expect(slug).toMatch(/^[a-z0-9]{6}$/)
  const cookie = res.headers.get('set-cookie')!
  expect(cookie).toContain('HttpOnly')
  expect(cookie).toContain('Secure')
  const token = cookie.match(new RegExp(`^host_token_${slug}=([^;]+)`))![1]!
  expect(fetchFixture).toHaveBeenCalledTimes(1)
  const { queries } = JSON.parse(String(fetchFixture.mock.calls[0]?.[1]?.body))
  expect(queries[0].query).toContain('insert into "rooms"')
  expect(queries[0].params).toEqual(expect.arrayContaining([slug, 'SGD', '508', createHash('sha256').update(token).digest('hex')]))
  expect(queries[0].params).not.toContain(token)
  expect(queries[1].query).toContain('insert into "room_items"')
  expect(queries[1].params).toEqual([queries[0].params[0], 'Tea', '251', '0', queries[0].params[0], 'Tea', '250', '1'])
})

test.each([
  { currency: 'EUR' }, { items: [] }, { items: [{ ...payload.items[0], qty: 100_000 }] },
  { duitnowQrDataUrl: 'data:image/png;base64,AAAA' }, { discountCents: 1000 },
])('rejects invalid room choices before any write: %j', async (overrides) => {
  const res = await post({ ...payload, ...overrides })
  expect(res.status).toBe(400)
  expect(res.headers.has('set-cookie')).toBe(false)
  expect(fetchFixture).not.toHaveBeenCalled()
})

test('does not issue a host cookie when Neon rejects the batch', async () => {
  fetchFixture.mockResolvedValueOnce(Response.json({ message: 'unavailable', code: '08006' }, { status: 400 }))
  const res = await post(payload)
  expect(res.status).toBe(500)
  expect(res.headers.has('set-cookie')).toBe(false)
})

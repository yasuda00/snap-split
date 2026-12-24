import { createHmac } from 'node:crypto'
import { createApp, toWebHandler } from 'h3'
import { beforeEach, expect, test, vi } from 'vitest'
import webhook from '../server/api/webhooks/liveblocks.post'

const fetchFixture = vi.fn<typeof fetch>()
const handle = toWebHandler(createApp().use(webhook))
const fixtureKey = Buffer.from('local-webhook-test')
const dish = '42ea8571-5b6f-4ef5-9c5e-992e99379dec'
const lin = '0bf476b4-f85d-4f24-8ce4-b34097882abc'
const mel = '35b30db7-cbbe-4cf6-98de-fdceade61155'

function deliver(type = 'storageUpdated', numActiveUsers = 0, valid = true) {
  const id = 'test-delivery'
  const time = Math.floor(Date.now() / 1000)
  const body = JSON.stringify({ type, data: { roomId: 'split:abc123', numActiveUsers } }, null, 2)
  const signature = createHmac('sha256', fixtureKey).update(`${id}.${time}.${body}`).digest('base64')
  return handle(new Request('https://localhost/api/webhooks/liveblocks', { method: 'POST', body, headers: {
    'content-type': 'application/json', 'webhook-id': id, 'webhook-timestamp': String(time),
    'webhook-signature': `v1,${valid ? signature : 'invalid'}`,
  } }))
}
function rows(...rows: string[][]) {
  return Response.json({ fields: [{ dataTypeID: 25 }], rows, rowCount: rows.length })
}

beforeEach(() => {
  vi.stubEnv('LIVEBLOCKS_WEBHOOK_SECRET', `whsec_${fixtureKey.toString('base64')}`)
  vi.stubEnv('DATABASE_URL', 'postgresql://fixture:fixture@fixture.invalid/neondb')
  vi.stubGlobal('useRuntimeConfig', () => ({ liveblocksSecretKey: 'sk_test_fixture' }))
  vi.stubGlobal('fetch', fetchFixture)
  fetchFixture.mockReset().mockRejectedValue(new Error('Unexpected provider call'))
})

test('disabled webhook is a no-op and invalid signatures are rejected before provider calls', async () => {
  expect((await deliver('storageUpdated', 0, false)).status).toBe(400)
  vi.stubEnv('LIVEBLOCKS_WEBHOOK_SECRET', '')
  expect(await (await deliver()).json()).toEqual({ skipped: true })
  expect(fetchFixture).not.toHaveBeenCalled()
})

test('last-leave delivery cannot snapshot a room with people back online', async () => {
  expect(await (await deliver('userLeft', 1)).json()).toEqual({ skipped: true })
  fetchFixture.mockResolvedValueOnce(rows(['room-id'])).mockResolvedValueOnce(Response.json({ data: [{ id: lin }] }))
  expect(await (await deliver('userLeft')).json()).toEqual({ skipped: true })
  expect(fetchFixture).toHaveBeenCalledTimes(2)
})

test('a guest who returns during the Storage read prevents the backup write', async () => {
  fetchFixture.mockResolvedValueOnce(rows(['room-id']))
    .mockResolvedValueOnce(Response.json({ data: [] }))
    .mockResolvedValueOnce(Response.json({ claims: { [dish]: [lin] } }))
    .mockResolvedValueOnce(Response.json({ data: [{ id: lin }] }))
  expect(await (await deliver('userLeft')).json()).toEqual({ skipped: true })
  expect(fetchFixture).toHaveBeenCalledTimes(4)
})

test.each(['storageUpdated', 'userLeft'])('%s stores merged claims only for an open idle room', async type => {
  fetchFixture.mockResolvedValueOnce(rows(['room-id']))
    .mockResolvedValueOnce(Response.json({ data: [] }))
    .mockResolvedValueOnce(Response.json({ claims: { [dish]: [lin] }, taps: { [`${dish}:${lin}`]: false, [`${dish}:${mel}`]: true } }))
    .mockResolvedValueOnce(Response.json({ data: [] }))
    .mockResolvedValueOnce(rows(['room-id']))
  const result = await deliver(type)
  expect(result.status).toBe(200)
  expect(await result.json()).toEqual({ saved: true })
  const write = JSON.parse(String(fetchFixture.mock.calls[4]?.[1]?.body))
  expect(JSON.parse(write.params[0])).toEqual({ [dish]: [mel] })
  expect(write.query).toContain('"rooms"."status" =')
  expect(write.params).toContain('open')
})

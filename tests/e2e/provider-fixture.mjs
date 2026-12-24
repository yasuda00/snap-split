// Loaded only by Playwright's Node process, not bundled with the application.
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const db = new PGlite('memory://')
const migrations = new URL('../../drizzle/', import.meta.url)
for (const file of (await readdir(migrations)).filter(name => name.endsWith('.sql')).sort()) {
  await db.exec(await readFile(new URL(file, migrations), 'utf8'))
}
const { rows: [room] } = await db.query(`
  insert into rooms (slug, merchant_name, currency, tax_cents, service_charge_cents, discount_cents, rounding_cents, grand_total_cents, host_token_hash, status, duitnow_emv_payload)
  values ('e2emkn', 'E2E Makan', 'MYR', 0, 0, 0, 0, 2468, 'fixture', 'settled', '0002010102112604000053034585802MY5904CAFE6304C45C')
  returning id
`)
for (const [guestId, token, nickname] of [
  ['0bf476b4-f85d-4f24-8ce4-b34097882abc', '5f65bb61-aaaa-4fed-a89a-bbb8af2f0aa8', 'Lin'],
  ['35b30db7-cbbe-4cf6-98de-fdceade61155', '33865dbc-7e18-40cf-876e-2fe1daed1d75', 'Mel'],
]) {
  await db.query('insert into room_guests values ($1, $2, $3)', [room.id, guestId, createHash('sha256').update(token).digest('hex')])
  await db.query('insert into participant_shares (room_id, guest_id, subtotal_cents, extra_cents, total_cents, nickname, payment_cents) values ($1, $2, 1234, 0, 1234, $3, 1234)', [room.id, guestId, nickname])
}

const fetchLocal = globalThis.fetch
const now = Math.floor(Date.now() / 1000)
const payload = Buffer.from(JSON.stringify({ k: 'acc', iat: now, exp: now + 3600, perms: { 'split:e2emkn': ['*:read', 'room:presence:write'] } })).toString('base64url')
let scans = 0

globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input)
  if (url.href === 'https://fixture.invalid/reset-slip' && init?.method === 'POST') {
    await db.query("update participant_shares set status = 'unpaid', payment_ref_tail = null, payment_ref_hash = null")
    scans = 0
    return new Response(null, { status: 204 })
  }
  if (url.hostname === 'api.fixture.invalid' && url.pathname === '/sql') {
    const { query, params } = JSON.parse(init.body)
    try {
      // Neon HTTP returns text values and lets the SDK decode them using the field OIDs.
      const result = await db.query(query, params, { rowMode: 'array', parsers: new Proxy({}, { get: () => text => text }) })
      return Response.json({ ...result, rowCount: result.rows.length })
    } catch (error) {
      return Response.json({ message: error.message, code: error.code, constraint: error.constraint }, { status: 400 })
    }
  }
  if (url.hostname === 'redis.fixture.invalid') {
    return Response.json(url.pathname === '/pipeline' ? [{ result: 0 }] : { result: 0 })
  }
  if (url.hostname === 'generativelanguage.googleapis.com' && url.pathname.endsWith(':generateContent')) {
    const body = JSON.parse(init.body)
    if (!body.contents.some(content => content.parts.some(part => part.inlineData?.mimeType === 'image/webp' && part.inlineData.data))) {
      throw new Error('Expected compressed inline receipt')
    }
    const text = JSON.stringify({ isBankTransferReceipt: true, isSuccessful: true, currency: 'MYR', amountPaidCents: ++scans === 1 ? 1200 : 1234, referenceId: 'E2EREF1234' })
    return Response.json({ candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP' }] })
  }
  if (url.origin === 'https://api.liveblocks.io') {
    if (url.pathname === '/v2/authorize-user') return Response.json({ token: `fixture.${payload}.fixture` })
    if (decodeURIComponent(url.pathname) === '/v2/rooms/split:e2emkn/broadcast-event') {
      return fetchLocal('http://127.0.0.1:3198', { method: 'POST', body: init.body })
    }
  }
  if (url.hostname === '127.0.0.1') return fetchLocal(input, init)
  throw new Error(`Unexpected fixture egress: ${url.hostname}`)
}

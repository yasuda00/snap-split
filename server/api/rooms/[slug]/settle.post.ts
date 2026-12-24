import { eq, sql } from 'drizzle-orm'
import { createError, defineEventHandler, getRouterParam, readValidatedBody } from 'h3'
import { SettleBody, type SettlementLine } from '../../../../shared/schemas/settlement'
import { calculateSplits, itemAllocations } from '../../../../shared/utils/split-math'
import { getDb } from '../../../db'
import { rooms, roomItems } from '../../../db/schema'
import { isRoomHost } from '../../../utils/room-cookies'

export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug')
  if (!slug || !/^[a-z0-9]{6}$/.test(slug)) throw createError({ statusCode: 404 })

  const db = getDb()
  const { id, currency, taxCents, serviceChargeCents, discountCents, roundingCents, grandTotalCents, hostTokenHash, status } = rooms
  const [room] = await db.select({ id, currency, taxCents, serviceChargeCents, discountCents, roundingCents, grandTotalCents, hostTokenHash, status })
    .from(rooms).where(eq(rooms.slug, slug)).limit(1)
  if (!room) throw createError({ statusCode: 404 })
  if (!isRoomHost(event, slug, room.hostTokenHash)) throw createError({ statusCode: 403, statusMessage: 'Only the host can settle the bill' })
  if (room.status === 'settled') return { status: 'settled' as const }

  const { participants, claims, splitUnclaimed } = await readValidatedBody(event, body => SettleBody.parse(body))
  const rows = await db.select().from(roomItems).where(eq(roomItems.roomId, room.id)).orderBy(roomItems.sortOrder)
  const items = rows.map(item => ({ ...item, qty: 1 }))
  const itemIds = new Set(items.map(item => item.id))
  const guestIds = new Set(participants.map(person => person.guestId))
  if (Object.entries(claims).some(([id, ids]) => !itemIds.has(id) || ids.some(guestId => !guestIds.has(guestId)))) {
    throw createError({ statusCode: 400, statusMessage: 'Claims must refer to room items and participants' })
  }
  for (const item of items) {
    if (claims[item.id]?.length) continue
    if (!splitUnclaimed) throw createError({ statusCode: 409, statusMessage: 'Items still need claimants' })
    claims[item.id] = [...guestIds]
  }

  const shares = calculateSplits({ ...room, items }, claims, participants)
  const breakdown = new Map(participants.map(({ guestId }) => [guestId, [] as SettlementLine[]]))
  for (const { guestId, item, cents } of itemAllocations(items, claims, guestIds)) {
    breakdown.get(guestId)!.push({ itemId: item.id, name: item.name, cents })
  }
  const rate = room.currency === 'MYR' ? 1 : await getMyrRate(room.currency)
  const snapshot = shares.map((share, index) => ({
    ...share,
    nickname: participants[index]!.nickname,
    lines: breakdown.get(share.guestId)!,
    paymentCents: Math.round(share.totalCents * rate),
  }))
  if (snapshot.some(share => !Number.isSafeInteger(share.paymentCents))) throw createError({ statusCode: 422, statusMessage: 'Payment amount is out of range' })

  // Claim the transition and write its shares in one statement; a concurrent retry inserts nothing.
  try {
    await db.execute(sql`
      with settled as (
        update rooms set status = 'settled' where id = ${room.id} and status = 'open' returning id
      )
      insert into participant_shares (room_id, guest_id, nickname, subtotal_cents, extra_cents, total_cents, lines, payment_cents)
      select settled.id, share."guestId", share.nickname, share."subtotalCents", share."extraCents",
             share."totalCents", share.lines, share."paymentCents"
      from settled cross join jsonb_to_recordset(${JSON.stringify(snapshot)}::jsonb) as share(
        "guestId" text, nickname text, "subtotalCents" bigint, "extraCents" bigint, "totalCents" bigint,
        lines jsonb, "paymentCents" bigint
      )
    `)
  } catch {
    throw createError({ statusCode: 500, statusMessage: 'Could not save settlement' })
  }
  return { status: 'settled' as const }
})

async function getMyrRate(currency: string) {
  try {
    const url = new URL('https://api.frankfurter.dev/v1/latest')
    url.search = new URLSearchParams({ base: currency, symbols: 'MYR' }).toString()
    const response = await fetch(url, { signal: AbortSignal.timeout(8_000) })
    if (response.ok) {
      const { rates } = await response.json() as { rates?: { MYR?: number } }
      const rate = rates?.MYR
      if (typeof rate === 'number' && Number.isFinite(rate) && rate > 0) return rate
    }
  } catch { /* Keep the bill open if there is no usable conversion. */ }
  throw createError({ statusCode: 503, statusMessage: 'MYR conversion unavailable. Try again shortly.' })
}

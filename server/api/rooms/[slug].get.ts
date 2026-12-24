import { eq } from 'drizzle-orm'
import { createError, defineEventHandler, getRouterParam, setResponseHeader } from 'h3'
import { getDb } from '../../db'
import { participantShares, rooms, roomItems } from '../../db/schema'

export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  const slug = getRouterParam(event, 'slug')
  if (!slug || !/^[a-z0-9]{6}$/.test(slug)) throw createError({ statusCode: 404 })

  const db = getDb()
  const [room] = await db.select({
    id: rooms.id,
    merchantName: rooms.merchantName,
    currency: rooms.currency,
    grandTotalCents: rooms.grandTotalCents,
    taxCents: rooms.taxCents,
    serviceChargeCents: rooms.serviceChargeCents,
    discountCents: rooms.discountCents,
    roundingCents: rooms.roundingCents,
    status: rooms.status,
    duitnowQrDataUrl: rooms.duitnowQrDataUrl,
    duitnowEmvPayload: rooms.duitnowEmvPayload,
    duitnowIdLabel: rooms.duitnowIdLabel,
  }).from(rooms).where(eq(rooms.slug, slug)).limit(1)
  if (!room) throw createError({ statusCode: 404 })
  const { id, duitnowQrDataUrl, duitnowEmvPayload, duitnowIdLabel, ...details } = room
  const items = await db.select({ id: roomItems.id, name: roomItems.name, priceCents: roomItems.priceCents })
    .from(roomItems).where(eq(roomItems.roomId, id)).orderBy(roomItems.sortOrder)
  const receipt = { ...details, items: items.map(item => ({ ...item, qty: 1 })) }
  if (room.status === 'open') return { ...receipt, status: 'open' as const }

  const { guestId, nickname, subtotalCents, extraCents, totalCents, lines, paymentCents, status, paid, paymentRefTail } = participantShares
  const shares = await db.select({ guestId, nickname, subtotalCents, extraCents, totalCents, lines, paymentCents, status, legacyReportedPaid: paid, paymentRefTail })
    .from(participantShares).where(eq(participantShares.roomId, id)).orderBy(nickname, guestId)
  return { ...receipt, status: 'settled' as const, duitnowQrDataUrl, duitnowEmvPayload, duitnowIdLabel, shares }
})

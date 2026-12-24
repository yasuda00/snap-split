import { Liveblocks } from '@liveblocks/node'
import { and, eq, exists, ne } from 'drizzle-orm'
import { createError, defineEventHandler, getRouterParam, readValidatedBody } from 'h3'
import { z } from 'zod'
import { liveRoomId } from '../../../../shared/schemas/guest'
import { getDb } from '../../../db'
import { participantShares, roomGuests, rooms } from '../../../db/schema'
import { tokenHash } from '../../../utils/room-cookies'

const PaidBody = z.object({ guestId: z.uuid(), paymentToken: z.uuid(), paid: z.boolean() })

export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug')
  if (!slug || !/^[a-z0-9]{6}$/.test(slug)) throw createError({ statusCode: 404 })
  const { guestId, paymentToken, paid } = await readValidatedBody(event, body => PaidBody.parse(body))
  const db = getDb()
  const [room] = await db.select({ id: rooms.id, status: rooms.status }).from(rooms).where(eq(rooms.slug, slug)).limit(1)
  if (!room) throw createError({ statusCode: 404 })
  if (room.status !== 'settled') throw createError({ statusCode: 409, statusMessage: 'Room is not settled' })
  const scope = and(
    eq(participantShares.roomId, room.id), eq(participantShares.guestId, guestId),
    exists(db.select({ guestId: roomGuests.guestId }).from(roomGuests).where(and(
      eq(roomGuests.roomId, room.id), eq(roomGuests.guestId, guestId), eq(roomGuests.paymentTokenHash, tokenHash(paymentToken)),
    ))),
  )
  const [updated] = await db.update(participantShares).set({ paid }).where(and(scope, ne(participantShares.paid, paid)))
    .returning({ guestId: participantShares.guestId, paid: participantShares.paid,
      nickname: participantShares.nickname, amountCents: participantShares.paymentCents })
  if (!updated) {
    const [existing] = await db.select({ guestId: participantShares.guestId, paid: participantShares.paid }).from(participantShares).where(scope)
    if (!existing) throw createError({ statusCode: 403, statusMessage: 'Only this participant can change their payment status' })
    return existing
  }
  const secret = useRuntimeConfig(event).liveblocksSecretKey
  if (secret) {
    try {
      await new Liveblocks({ secret }).broadcastEvent(liveRoomId(slug),
        updated.paid && updated.amountCents !== null && updated.amountCents >= 0
          ? { type: 'FRIEND_PAID', nickname: updated.nickname, amountCents: updated.amountCents }
          : { type: 'PAYMENT_STATUS_CHANGED' },
        { signal: AbortSignal.timeout(2000) })
    } catch { /* Celebration is best-effort; payment was already saved. */ }
  }
  return { guestId: updated.guestId, paid: updated.paid }
})

import { Liveblocks } from '@liveblocks/node'
import { eq, sql } from 'drizzle-orm'
import { createError, defineEventHandler, readValidatedBody, setResponseHeader } from 'h3'
import { z } from 'zod'
import { GuestProfileSchema, liveRoomId } from '../../shared/schemas/guest'
import { getDb } from '../db'
import { roomGuests, rooms } from '../db/schema'
import { isRoomHost, tokenHash } from '../utils/room-cookies'

const AuthBody = GuestProfileSchema.extend({ roomSlug: z.string().regex(/^[a-z0-9]{6}$/), paymentToken: z.uuid() })

export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  const { roomSlug, guestId, nickname, color, paymentToken } = await readValidatedBody(event, body => AuthBody.parse(body))
  const db = getDb()
  const [room] = await db.select({ hostTokenHash: rooms.hostTokenHash, status: rooms.status, id: rooms.id })
    .from(rooms).where(eq(rooms.slug, roomSlug)).limit(1)
  if (!room) throw createError({ statusCode: 404, statusMessage: 'Room not found' })

  if (room.status === 'settled') throw createError({ statusCode: 409, statusMessage: 'Room already settled' })
  const isHost = isRoomHost(event, roomSlug, room.hostTokenHash)

  const secret = useRuntimeConfig(event).liveblocksSecretKey
  if (!secret) throw createError({ statusCode: 503, statusMessage: 'Live rooms are not configured' })
  const hash = tokenHash(paymentToken)
  const [guest] = await db.insert(roomGuests).values({ roomId: room.id, guestId, paymentTokenHash: hash })
    .onConflictDoUpdate({ target: [roomGuests.roomId, roomGuests.guestId], set: { paymentTokenHash: sql`excluded.payment_token_hash` },
      setWhere: eq(roomGuests.paymentTokenHash, hash) }).returning({ guestId: roomGuests.guestId })
  if (!guest) throw createError({ statusCode: 403, statusMessage: 'Guest profile does not match this browser' })
  try {
    const session = new Liveblocks({ secret }).prepareSession(guestId, { userInfo: { nickname, color, isHost } })
    session.allow(liveRoomId(roomSlug), session.FULL_ACCESS)
    const { status, body } = await session.authorize()
    if (status === 200) return JSON.parse(body) as { token: string }
  } catch {
    // Do not return provider errors or credentials to the browser.
  }
  throw createError({ statusCode: 502, statusMessage: 'Could not authorize live room' })
})

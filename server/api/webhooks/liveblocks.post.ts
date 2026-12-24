import { Liveblocks, LiveblocksError, WebhookHandler } from '@liveblocks/node'
import { and, eq, isNull, lt, or } from 'drizzle-orm'
import { createError, defineEventHandler, readRawBody } from 'h3'
import { z } from 'zod'
import { liveRoomId } from '../../../shared/schemas/guest'
import { SettleBody } from '../../../shared/schemas/settlement'
import { readLiveClaims } from '../../../shared/utils/live-claims'
import { getDb } from '../../db'
import { rooms } from '../../db/schema'

const storageClaims = z.object({
  claims: SettleBody.shape.claims.default({}),
  taps: z.record(z.string().refine(key => {
    const ids = key.split(':')
    return ids.length === 2 && ids.every(id => z.uuid().safeParse(id).success)
  }), z.boolean()).default({}),
})

export default defineEventHandler(async (request) => {
  const webhookSecret = process.env.LIVEBLOCKS_WEBHOOK_SECRET
  if (!webhookSecret) return { skipped: true }
  const rawBody = await readRawBody(request)
  let event
  try {
    event = new WebhookHandler(webhookSecret).verifyRequest({ headers: request.node.req.headers, rawBody: rawBody ?? '' })
  } catch {
    throw createError({ statusCode: 400, statusMessage: 'Invalid Liveblocks webhook' })
  }
  if (event.type !== 'storageUpdated' && event.type !== 'userLeft') return { skipped: true }
  if (event.type === 'userLeft' && event.data.numActiveUsers !== 0) return { skipped: true }
  const { roomId } = event.data
  const slug = roomId.split(':').at(-1) ?? ''
  if (!/^[a-z0-9]{6}$/.test(slug) || liveRoomId(slug) !== roomId) return { skipped: true }
  const db = getDb()
  const [room] = await db.select({ id: rooms.id }).from(rooms)
    .where(and(eq(rooms.slug, slug), eq(rooms.status, 'open'))).limit(1)
  if (!room) return { skipped: true }

  const secret = useRuntimeConfig(request).liveblocksSecretKey
  if (!secret) throw createError({ statusCode: 503, statusMessage: 'Live rooms are not configured' })
  const liveblocks = new Liveblocks({ secret })
  try {
    const signal = AbortSignal.timeout(8000)
    if ((await liveblocks.getActiveUsers(roomId, { signal })).data.length) return { skipped: true }
    const sampledAt = new Date()
    const storage = await liveblocks.getStorageDocument(roomId, 'json', { signal })
    if ((await liveblocks.getActiveUsers(roomId, { signal })).data.length) return { skipped: true }
    const { claims, taps } = storageClaims.parse(storage)
    const snapshot = SettleBody.shape.claims.parse(Object.fromEntries(readLiveClaims(Object.entries(claims), Object.entries(taps))))
    const [saved] = await db.update(rooms).set({ claimsBackup: snapshot, claimsBackedUpAt: sampledAt }).where(and(
      eq(rooms.id, room.id), eq(rooms.status, 'open'),
      or(isNull(rooms.claimsBackedUpAt), lt(rooms.claimsBackedUpAt, sampledAt)),
    )).returning({ id: rooms.id })
    return { saved: Boolean(saved) }
  } catch (error) {
    if (error instanceof LiveblocksError && error.status === 404) return { skipped: true }
    throw createError({ statusCode: 502, statusMessage: 'Could not back up room claims' })
  }
})

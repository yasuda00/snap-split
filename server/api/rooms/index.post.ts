import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { createError, defineEventHandler, getRequestProtocol, readValidatedBody, setCookie } from 'h3'
import { CreateRoomSchema, roomTotalCents } from '../../../shared/schemas/room'
import { expandMultiQtyItems } from '../../../shared/utils/split-math'
import { getDb } from '../../db'
import { rooms, roomItems } from '../../db/schema'

export default defineEventHandler(async (event) => {
  if (event.method !== 'POST') throw createError({ statusCode: 405 })
  const { items, ...details } = await readValidatedBody(event, body => CreateRoomSchema.parse(body))
  const grandTotalCents = roomTotalCents({ ...details, items })
  const id = randomUUID()
  const rows = expandMultiQtyItems(items).map(({ name, priceCents }, sortOrder) => ({
    roomId: id, name, priceCents, sortOrder,
  }))
  const hostToken = randomBytes(32).toString('base64url')
  const hostTokenHash = createHash('sha256').update(hostToken).digest('hex')
  const db = getDb()

  for (let attempt = 0; attempt < 5; attempt++) {
    const slug = randomInt(36 ** 6).toString(36).padStart(6, '0')
    try {
      await db.batch([
        db.insert(rooms).values({ ...details, id, slug, hostTokenHash, grandTotalCents }),
        db.insert(roomItems).values(rows),
      ])
    } catch (error) {
      const cause = ((error as { cause?: unknown })?.cause ?? error) as { code?: string, constraint?: string }
      if (cause?.code === '23505' && cause.constraint === 'rooms_slug_unique') continue
      throw createError({ statusCode: 500, statusMessage: 'Could not create room' })
    }

    setCookie(event, `host_token_${slug}`, hostToken, {
      httpOnly: true, sameSite: 'lax', path: '/',
      secure: !import.meta.dev || getRequestProtocol(event) === 'https',
      maxAge: 60 * 60 * 24 * 30,
    })
    return { slug }
  }
  throw createError({ statusCode: 503, statusMessage: 'Could not allocate a room link' })
})

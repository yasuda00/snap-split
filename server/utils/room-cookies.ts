import { createHash, timingSafeEqual } from 'node:crypto'
import { getCookie, type H3Event } from 'h3'

export function tokenHash(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

export function isRoomHost(event: H3Event, slug: string, hash: string) {
  const token = getCookie(event, `host_token_${slug}`)
  const stored = Buffer.from(hash, 'hex')
  return !!token && stored.length === 32 && timingSafeEqual(Buffer.from(tokenHash(token), 'hex'), stored)
}

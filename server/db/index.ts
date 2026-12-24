import { neon } from '@neondatabase/serverless'
import { drizzle } from 'drizzle-orm/neon-http'

let db: ReturnType<typeof connect> | undefined

function connect() {
  const url = process.env.DATABASE_URL
  if (!url) throw new Error('DATABASE_URL is not set')
  return drizzle({ client: neon(url) })
}

export function getDb() {
  return db ??= connect()
}

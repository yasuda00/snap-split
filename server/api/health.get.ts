import { z } from 'zod'
import { getDb } from '../db'

const HealthSchema = z.object({ ok: z.number() })

// Stack smoke route: proves Drizzle (neon-http) + Zod respond through Nitro.
export default defineEventHandler(async () => {
  const result = await getDb().execute('select 1 as ok')
  return HealthSchema.parse(result.rows[0])
})

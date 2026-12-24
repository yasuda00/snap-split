import { z } from 'zod'
import { GuestProfileSchema } from './guest'
import { maxRoomItems } from './room'

const maxParticipants = 100
export const SettleBody = z.object({
  participants: z.array(GuestProfileSchema.omit({ color: true })).min(1).max(maxParticipants)
    .refine(people => new Set(people.map(p => p.guestId)).size === people.length),
  claims: z.record(z.uuid(), z.array(z.uuid()).max(maxParticipants))
    .refine(claims => Object.keys(claims).length <= maxRoomItems),
  splitUnclaimed: z.boolean().default(false),
})

export type SettlementLine = { itemId: string, name: string, cents: number }

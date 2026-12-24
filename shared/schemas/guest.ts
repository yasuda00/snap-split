import { z } from 'zod'

export const avatarColors = {
  Teal: '#0f766e',
  Blue: '#1d4ed8',
  Plum: '#7e22ce',
  Rose: '#be123c',
  Rust: '#9a3412',
} as const

export const GuestProfileSchema = z.object({
  guestId: z.uuid(),
  nickname: z.string().trim().min(1).max(32),
  color: z.enum(Object.values(avatarColors)),
})
export type GuestProfile = z.infer<typeof GuestProfileSchema>

export function liveRoomId(slug: string) {
  return `split:${slug}`
}

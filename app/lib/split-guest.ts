import { GuestProfileSchema, type GuestProfile } from '#shared/schemas/guest'

const guestProfileKey = 'snap_guest_profile'
const inMemory = new Map<string, string>()
let currentProfile: GuestProfile | undefined

export function saveGuestProfile(profile: GuestProfile) {
  currentProfile = profile
  try { localStorage.setItem(guestProfileKey, JSON.stringify(profile)) } catch { /* Keep it for this visit. */ }
}

export function savedGuestProfile() {
  if (currentProfile) return currentProfile
  try {
    const result = GuestProfileSchema.safeParse(JSON.parse(localStorage.getItem(guestProfileKey) ?? 'null'))
    if (result.success) return result.data
  } catch { /* Storage may be unavailable. */ }
}

export function guestPaymentToken(slug: string, guestId: string, create = false) {
  const key = `snap_payment_${slug}_${guestId}`
  let token = inMemory.get(key)
  try { token ??= localStorage.getItem(key) ?? undefined } catch { /* Use memory for this visit. */ }
  if (!token && create) {
    token = crypto.randomUUID()
    try { localStorage.setItem(key, token) } catch { /* Use memory for this visit. */ }
    inMemory.set(key, token)
  }
  return token
}


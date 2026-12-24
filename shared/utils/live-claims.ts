export function claimKey(itemId: string, guestId: string) {
  return `${itemId}:${guestId}`
}

// Older open rooms have per-dish arrays. A per-guest entry overrides only that guest.
export function readLiveClaims(legacy: Iterable<[string, string[]]>, taps: Iterable<[string, boolean]>) {
  const claims = new Map(Array.from(legacy, ([itemId, guests]) => [itemId, new Set(guests)] as const))
  for (const [key, claimed] of taps) {
    const separator = key.indexOf(':')
    if (separator < 1) continue
    const itemId = key.slice(0, separator)
    const guestId = key.slice(separator + 1)
    const people = claims.get(itemId) ?? new Set<string>()
    if (claimed) people.add(guestId)
    else people.delete(guestId)
    claims.set(itemId, people)
  }
  return new Map(Array.from(claims).filter(([, people]) => people.size).map(([itemId, people]) => [itemId, [...people]]))
}

import type { ClaimMap, ReceiptLines, ParticipantShare, ReceiptItem } from '../schemas/receipt'

/** Expand receipt lines with unique IDs into individually claimable items. */
export function expandMultiQtyItems(items: readonly ReceiptItem[]): ReceiptItem[] {
  const usedIds = new Set(items.map(item => item.id))
  return items.flatMap(item => {
    if (item.qty === 1) return [item]

    const priceCents = Math.floor(item.priceCents / item.qty)
    const remainder = item.priceCents % item.qty
    return Array.from({ length: item.qty }, (_, index) => {
      let id = `${item.id}:${index + 1}`
      while (usedIds.has(id)) id += ':'
      usedIds.add(id)
      return {
        ...item,
        id,
        qty: 1,
        priceCents: priceCents + (index < remainder ? 1 : 0),
      }
    })
  })
}

export function* itemAllocations(items: readonly ReceiptItem[], claims: ClaimMap, guestIds: ReadonlySet<string> | ReadonlyMap<string, unknown>) {
  for (const item of expandMultiQtyItems(items)) {
    const itemClaims = Object.hasOwn(claims, item.id) ? claims[item.id] ?? [] : []
    const ids = [...new Set(itemClaims)].filter(id => guestIds.has(id)).sort()
    if (!ids.length) continue
    const base = Math.floor(item.priceCents / ids.length)
    const remainder = item.priceCents % ids.length
    for (const [index, guestId] of ids.entries()) {
      yield { guestId, item, cents: base + (index < remainder ? 1 : 0) }
    }
  }
}

/**
 * Split original receipt lines using claims keyed by expanded IDs. Guest IDs
 * must be unique. Shares follow participant order; extras wait for a valid claim.
 * Throws if a computed amount or total falls outside the safe integer range.
 */
export function calculateSplits(
  receipt: ReceiptLines,
  claims: ClaimMap,
  participants: readonly { guestId: string }[],
): ParticipantShare[] {
  const subtotals = new Map(participants.map(({ guestId }) => [guestId, 0n]))
  const claimants = new Set<string>()
  for (const { guestId, cents } of itemAllocations(receipt.items, claims, subtotals)) {
    claimants.add(guestId)
    subtotals.set(guestId, subtotals.get(guestId)! + BigInt(cents))
  }

  if (claimants.size === 0) {
    return participants.map(({ guestId }) => ({ guestId, subtotalCents: 0, extraCents: 0, totalCents: 0 }))
  }

  const claimedSubtotal = [...subtotals.values()].reduce((sum, subtotal) => sum + subtotal, 0n)
  const netExtraCents = BigInt(receipt.taxCents) + BigInt(receipt.serviceChargeCents)
    + BigInt(receipt.roundingCents) - BigInt(receipt.discountCents)

  toSafeCents(claimedSubtotal + netExtraCents)

  // Free-only claims have no price weights; give each claimant equal weight.
  const denominator = claimedSubtotal || BigInt(claimants.size)
  const allocations = [...subtotals].map(([guestId, subtotal]) => {
    const weight = claimedSubtotal > 0n ? subtotal : BigInt(claimants.has(guestId))
    const numerator = netExtraCents * weight
    const base = numerator / denominator
    const remainder = numerator % denominator
    // BigInt division truncates toward zero; largest remainder starts at floor.
    const extra = remainder < 0n ? base - 1n : base
    const fraction = remainder < 0n ? remainder + denominator : remainder
    return { guestId, subtotal, extra, fraction }
  })

  const leftover = netExtraCents - allocations.reduce((sum, row) => sum + row.extra, 0n)
  if (leftover > 0n) {
    const ranked = [...allocations].sort((a, b) => {
      if (a.fraction !== b.fraction) return a.fraction > b.fraction ? -1 : 1
      return a.guestId < b.guestId ? -1 : a.guestId > b.guestId ? 1 : 0
    })
    ranked.slice(0, Number(leftover)).forEach(row => { row.extra += 1n })
  }

  return allocations.map(({ guestId, subtotal, extra }) => ({
    guestId,
    subtotalCents: toSafeCents(subtotal),
    extraCents: toSafeCents(extra),
    totalCents: toSafeCents(subtotal + extra),
  }))
}

function toSafeCents(amount: bigint): number {
  const cents = Number(amount)
  if (!Number.isSafeInteger(cents)) throw new RangeError('Split amount exceeds the safe integer range')
  return cents
}

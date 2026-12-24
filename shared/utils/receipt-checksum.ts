import type { ParsedReceipt } from '../schemas/receipt'

export function receiptChecksumMatches(receipt: ParsedReceipt): boolean {
  const subtotal = receipt.items.reduce((sum, item) => sum + BigInt(item.priceCents), BigInt(0))
  return subtotal + BigInt(receipt.taxCents) + BigInt(receipt.serviceChargeCents)
    + BigInt(receipt.roundingCents) - BigInt(receipt.discountCents) === BigInt(receipt.grandTotalCents)
}

import { z } from 'zod'

/** A receipt line whose price in sen is the line total, not the unit price. */
export const ReceiptItemSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  qty: z.int().positive(),
  priceCents: z.int().nonnegative(),
})
export type ReceiptItem = z.infer<typeof ReceiptItemSchema>

export const ReceiptLinesSchema = z.object({
  items: z.array(ReceiptItemSchema).refine(
    items => new Set(items.map(item => item.id)).size === items.length,
    'Receipt line IDs must be unique',
  ),
  taxCents: z.int().nonnegative().default(0),
  serviceChargeCents: z.int().nonnegative().default(0),
  roundingCents: z.int().default(0),
  discountCents: z.int().nonnegative().default(0),
})
export type ReceiptLines = z.infer<typeof ReceiptLinesSchema>

export const ParsedReceiptSchema = ReceiptLinesSchema.extend({
  merchantName: z.string().min(1).optional(),
  grandTotalCents: z.int().nonnegative(),
})
export type ParsedReceipt = z.infer<typeof ParsedReceiptSchema>

export type ReceiptParseResult = { receipt: ParsedReceipt, checksumMatch: boolean }

/** Claimable item IDs mapped to claiming guest IDs. */
export const ClaimMapSchema = z.record(z.string().min(1), z.array(z.string().min(1)))
export type ClaimMap = z.infer<typeof ClaimMapSchema>

export const ParticipantShareSchema = z.object({
  guestId: z.string().min(1),
  subtotalCents: z.int().nonnegative(),
  extraCents: z.int(),
  totalCents: z.int(),
})
export type ParticipantShare = z.infer<typeof ParticipantShareSchema>

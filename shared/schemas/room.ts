import { z } from 'zod'
import { ReceiptItemSchema, ReceiptLinesSchema, type ReceiptLines } from './receipt'
import { duitNowEmvRejection, isDuitNowEmv } from '../utils/duitnow-emv'

export const currencies = ['MYR', 'JPY', 'THB', 'SGD', 'USD'] as const
export type Currency = typeof currencies[number]
export const maxRoomItems = 500
export const maxQrDataUrlLength = 29_999
const maxDuitNowEmvLength = 1024
export const DuitNowEmvSchema = z.string().max(maxDuitNowEmvLength).refine(isDuitNowEmv, 'Invalid MYR DuitNow QR payload')
export function duitNowPayloadRejection(raw: string) {
  return raw.length > maxDuitNowEmvLength ? 'payload-too-long' : duitNowEmvRejection(raw)
}
export const DuitNowIdSchema = z.string().trim().min(1).max(80)
const cents = z.int().min(0).max(2_147_483_647)

export function roomTotalCents(receipt: ReceiptLines) {
  return receipt.items.reduce((sum, item) => sum + item.priceCents, 0)
    + receipt.taxCents + receipt.serviceChargeCents + receipt.roundingCents - receipt.discountCents
}

export const CreateRoomSchema = ReceiptLinesSchema.safeExtend({
  merchantName: z.string().trim().min(1).max(200).optional(),
  currency: z.enum(currencies),
  items: z.array(ReceiptItemSchema.extend({
    id: z.string().min(1).max(200),
    name: z.string().trim().min(1).max(200),
    qty: z.int().min(1).max(maxRoomItems),
    priceCents: cents,
  })).min(1).max(maxRoomItems).refine(
    items => items.reduce((sum, item) => sum + item.qty, 0) <= maxRoomItems,
    `A room can have at most ${maxRoomItems} individual items`,
  ),
  taxCents: cents.default(0),
  serviceChargeCents: cents.default(0),
  discountCents: cents.default(0),
  roundingCents: z.int().min(-2_147_483_648).max(2_147_483_647).default(0),
  duitnowQrDataUrl: z.string().max(maxQrDataUrlLength)
    .regex(/^data:image\/webp;base64,UklGR[A-Za-z0-9+/]{15,}={0,2}$/)
    .optional(),
  duitnowEmvPayload: DuitNowEmvSchema.optional(),
  duitnowIdLabel: DuitNowIdSchema.optional(),
}).refine(receipt => cents.safeParse(roomTotalCents(receipt)).success, 'The edited room total is out of range')

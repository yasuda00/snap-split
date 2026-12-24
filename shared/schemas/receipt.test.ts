import { expect, test } from 'vitest'
import { ClaimMapSchema, ParsedReceiptSchema, ParticipantShareSchema, ReceiptItemSchema } from './receipt'

test('receipt lines accept integer sen and reject fractional prices or nonpositive quantities', () => {
  const line = { id: 'tea', name: 'Teh Ais', qty: 3, priceCents: 960 }
  expect(ReceiptItemSchema.parse(line)).toEqual(line)
  expect(ReceiptItemSchema.safeParse({ ...line, priceCents: 960.5 }).success).toBe(false)
  expect(ReceiptItemSchema.safeParse({ ...line, qty: 0 }).success).toBe(false)
})

test('receipt adjustments default to zero and accept signed integer rounding only', () => {
  expect(ParsedReceiptSchema.parse({ items: [], roundingCents: -4, grandTotalCents: 0 })).toEqual({
    items: [], taxCents: 0, serviceChargeCents: 0, roundingCents: -4, discountCents: 0, grandTotalCents: 0,
  })
  expect(ParsedReceiptSchema.safeParse({ items: [], taxCents: 1.5, grandTotalCents: 0 }).success).toBe(false)
  expect(ParsedReceiptSchema.safeParse({ items: [] }).success).toBe(false)
})

test('rejects duplicate receipt line IDs so one claim cannot cover two lines', () => {
  const rice = { id: 'rice', name: 'Rice', qty: 1, priceCents: 300 }
  const soup = { id: 'rice', name: 'Soup', qty: 1, priceCents: 500 }
  expect(ParsedReceiptSchema.safeParse({ items: [rice, soup], grandTotalCents: 800 }).success).toBe(false)
  expect(ParsedReceiptSchema.safeParse({ items: [rice, { ...soup, id: 'soup' }], grandTotalCents: 800 }).success).toBe(true)
})

test('claim maps accept empty claims and require nonempty item and guest IDs', () => {
  expect(ClaimMapSchema.parse({})).toEqual({})
  expect(ClaimMapSchema.parse({ tea: ['lee', 'ana'] })).toEqual({ tea: ['lee', 'ana'] })
  expect(ClaimMapSchema.safeParse({ tea: [''] }).success).toBe(false)
  expect(ClaimMapSchema.safeParse({ '': ['ana'] }).success).toBe(false)
})

test('participant shares accept signed integer adjustments and reject fractional totals', () => {
  const share = { guestId: 'ana', subtotalCents: 4, extraCents: -4, totalCents: 0 }
  expect(ParticipantShareSchema.parse(share)).toEqual(share)
  expect(ParticipantShareSchema.safeParse({ ...share, totalCents: 0.5 }).success).toBe(false)
})

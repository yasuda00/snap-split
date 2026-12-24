import { expect, test } from 'vitest'
import { ReceiptLinesSchema } from '../schemas/receipt'
import { calculateSplits, expandMultiQtyItems } from './split-math'

const tea = { id: 'tea', name: 'Teh Ais', qty: 3, priceCents: 960 }

test('expands 3 Teh Ais into three independently claimable 320-sen units', () => {
  const single = { id: 'rice', name: 'Rice', qty: 1, priceCents: 500 }
  const units = expandMultiQtyItems([tea, single])
  expect(units).toEqual([
    { ...tea, id: 'tea:1', qty: 1, priceCents: 320 },
    { ...tea, id: 'tea:2', qty: 1, priceCents: 320 },
    { ...tea, id: 'tea:3', qty: 1, priceCents: 320 },
    single,
  ])
})

test('assigns indivisible line sen to the earliest units without changing the line total', () => {
  expect(expandMultiQtyItems([{ ...tea, priceCents: 1000 }]).map(unit => unit.priceCents))
    .toEqual([334, 333, 333])
})

test('keeps generated unit IDs distinct from existing line IDs', () => {
  const items = [tea, { ...tea, id: 'tea:1', qty: 1 }]
  const units = expandMultiQtyItems(items)
  expect(new Set(units.map(unit => unit.id)).size).toBe(4)
  expect(units[3]?.id).toBe('tea:1')
  expect(expandMultiQtyItems(items)).toEqual(units)
})

const guests = (...ids: string[]) => ids.map(guestId => ({ guestId }))
const dish = (id: string, priceCents: number) => ({ id, name: id, qty: 1, priceCents })

test('splits a shared dish and assigns leftover sen by sorted guest ID', () => {
  const receipt = ReceiptLinesSchema.parse({ items: [dish('rice', 1000)] })
  expect(calculateSplits(receipt, { rice: ['lee', 'mei', 'ana'] }, guests('mei', 'ana', 'lee'))).toEqual([
    { guestId: 'mei', subtotalCents: 333, extraCents: 0, totalCents: 333 },
    { guestId: 'ana', subtotalCents: 334, extraCents: 0, totalCents: 334 },
    { guestId: 'lee', subtotalCents: 333, extraCents: 0, totalCents: 333 },
  ])
})

test('charges only claimed expanded units and counts each known guest once per unit', () => {
  const receipt = ReceiptLinesSchema.parse({ items: [tea] })
  const [unit] = expandMultiQtyItems(receipt.items)
  const claims = { [unit!.id]: ['ana', 'ana', 'lee', 'departed'], 'deleted-unit': ['mei'] }
  expect(calculateSplits(receipt, claims, guests('ana', 'lee', 'mei')).map(share => share.totalCents))
    .toEqual([160, 160, 0])
})

test('weights all four receipt adjustments by claimed subtotals, excluding unclaimed dishes', () => {
  const receipt = ReceiptLinesSchema.parse({
    items: [dish('rice', 300), dish('soup', 100), dish('unclaimed', 600)],
    taxCents: 40, serviceChargeCents: 20, roundingCents: 1, discountCents: 21,
  })
  expect(calculateSplits(receipt, { rice: ['ana'], soup: ['lee'] }, guests('ana', 'lee', 'mei'))).toEqual([
    { guestId: 'ana', subtotalCents: 300, extraCents: 30, totalCents: 330 },
    { guestId: 'lee', subtotalCents: 100, extraCents: 10, totalCents: 110 },
    { guestId: 'mei', subtotalCents: 0, extraCents: 0, totalCents: 0 },
  ])
})

test('gives leftover extras to the largest fractions, breaking ties by guest ID', () => {
  const receipt = ReceiptLinesSchema.parse({
    items: [dish('rice', 450), dish('soup', 450), dish('tea', 100)], taxCents: 3,
  })
  const shares = calculateSplits(receipt, { rice: ['ana'], soup: ['lee'], tea: ['mei'] }, guests('mei', 'lee', 'ana'))
  expect(shares.map(share => share.extraCents)).toEqual([0, 1, 2])
  expect(shares.reduce((sum, share) => sum + share.totalCents, 0)).toBe(1003)
})

test('allocates a -4 sen cash rounding adjustment without dropping negative remainder', () => {
  const receipt = ReceiptLinesSchema.parse({ items: [dish('rice', 999)], roundingCents: -4 })
  const shares = calculateSplits(receipt, { rice: ['mei', 'ana', 'lee'] }, guests('lee', 'mei', 'ana'))
  expect(shares.map(share => share.extraCents)).toEqual([-1, -2, -1])
  expect(shares.reduce((sum, share) => sum + share.totalCents, 0)).toBe(995)
})

test('defers adjustments until there is at least one valid claim', () => {
  const receipt = ReceiptLinesSchema.parse({ items: [dish('rice', 999)], taxCents: 75 })
  expect(calculateSplits(receipt, {}, guests('lee', 'ana'))).toEqual([
    { guestId: 'lee', subtotalCents: 0, extraCents: 0, totalCents: 0 },
    { guestId: 'ana', subtotalCents: 0, extraCents: 0, totalCents: 0 },
  ])
  expect(calculateSplits(receipt, {}, [])).toEqual([])
})

test('zero-price claims split extras equally among claimants, not all participants', () => {
  const receipt = ReceiptLinesSchema.parse({ items: [dish('rice', 0)], taxCents: 3 })
  const shares = calculateSplits(receipt, { rice: ['lee', 'ana'] }, guests('mei', 'lee', 'ana'))
  expect(shares.map(share => share.totalCents)).toEqual([0, 1, 2])
})

test('a 100% voucher zeros every guest total without losing any discount sen', () => {
  const receipt = ReceiptLinesSchema.parse({ items: [dish('rice', 1000)], discountCents: 1000 })
  const shares = calculateSplits(receipt, { rice: ['ana', 'lee', 'mei'] }, guests('ana', 'mei', 'lee'))
  expect(shares.map(share => share.extraCents)).toEqual([-334, -333, -333])
  expect(shares.map(share => share.totalCents)).toEqual([0, 0, 0])
})

test('rejects a split whose total cannot be represented in safe integer sen', () => {
  const receipt = ReceiptLinesSchema.parse({
    items: [dish('rice', Number.MAX_SAFE_INTEGER)], taxCents: 2,
  })
  expect(() => calculateSplits(receipt, { rice: ['ana'] }, guests('ana'))).toThrow(RangeError)
})

import { expect, it } from 'vitest'
import { buildDynamicDuitNowQr, parseEmvQr } from './duitnow-emv'

// Independent CRC vector calculated with Python binascii.crc_hqx (initial value 65535).
it('reads a checksummed merchant payload in wire order', () => {
  expect(parseEmvQr('0002010102112604000053034585802MY5904CAFE6304C45C')).toEqual([
    { tag: '00', value: '01' }, { tag: '01', value: '11' }, { tag: '26', value: '0000' },
    { tag: '53', value: '458' }, { tag: '58', value: 'MY' }, { tag: '59', value: 'CAFE' },
    { tag: '63', value: 'C45C' },
  ])
})

it('inserts the exact amount and rewrites the dynamic indicator and CRC', () => {
  expect(buildDynamicDuitNowQr('0002010102112604000053034585802MY5904CAFE6304C45C', 1234))
    .toBe('000201010212260400005303458540512.345802MY5904CAFE63046915')
})
it.each(['https://example.org', '000201', '0003016304C45C', '0002010102112604000053034585802MY5904CAFE6304C45D', '0002010102112604000053034585802MY5904CAFE6304C45C0001X'])(
  'rejects invalid payload %s', raw => {
    expect(parseEmvQr(raw)).toBeNull()
    expect(buildDynamicDuitNowQr(raw, 100)).toBeNull()
  },
)

it('replaces an existing amount without duplicating it', () => {
  const qr = buildDynamicDuitNowQr('000201010212260400005303458540512.345802MY5904CAFE63046915', 7)
  expect(parseEmvQr(qr ?? '')?.filter(node => node.tag === '54')).toEqual([{ tag: '54', value: '0.07' }])
})

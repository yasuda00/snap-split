type EmvNode = { tag: string, value: string }

function crc16(input: string) {
  let crc = 0xFFFF
  for (const byte of new TextEncoder().encode(input)) {
    crc ^= byte << 8
    for (let bit = 0; bit < 8; bit++) {
      crc = ((crc << 1) ^ ((crc & 0x8000) ? 0x1021 : 0)) & 0xFFFF
    }
  }
  return crc.toString(16).padStart(4, '0').toUpperCase()
}

function readEmvQr(rawPayload: string) {
  const nodes: EmvNode[] = []
  const seen = new Set<string>()
  for (let offset = 0; offset < rawPayload.length;) {
    const header = rawPayload.slice(offset, offset + 4)
    if (!/^\d{4}$/.test(header)) return 'invalid-field-header' as const
    const tag = header.slice(0, 2)
    const length = Number(header.slice(2))
    const end = offset + 4 + length
    if (!length || end > rawPayload.length) return 'invalid-field-length' as const
    if (seen.has(tag)) return 'duplicate-field' as const
    const value = rawPayload.slice(offset + 4, end)
    if (tag === '63') {
      if (end !== rawPayload.length) return 'checksum-not-last' as const
      if (!/^[\dA-F]{4}$/.test(value)) return 'invalid-checksum-format' as const
      if (crc16(rawPayload.slice(0, end - 4)) !== value) return 'checksum-mismatch' as const
    }
    nodes.push({ tag, value })
    seen.add(tag)
    offset = end
  }
  if (nodes[0]?.tag !== '00' || nodes[0].value !== '01') return 'invalid-format-indicator' as const
  if (!seen.has('63')) return 'missing-checksum' as const
  return nodes
}

export function parseEmvQr(rawPayload: string): EmvNode[] | null {
  const result = readEmvQr(rawPayload)
  return typeof result === 'string' ? null : result
}

export function duitNowEmvRejection(raw: string) {
  const nodes = readEmvQr(raw)
  if (typeof nodes === 'string') return nodes
  const currency = nodes.find(({ tag }) => tag === '53')
  if (!currency) return 'missing-currency' as const
  if (currency.value !== '458') return 'currency-not-myr' as const
  const country = nodes.find(({ tag }) => tag === '58')
  if (!country) return 'missing-country' as const
  if (country.value !== 'MY') return 'country-not-my' as const
}

export function isDuitNowEmv(raw: string): boolean {
  return duitNowEmvRejection(raw) === undefined
}

export function buildDynamicDuitNowQr(rawPayload: string, amountCents: number): string | null {
  const nodes = parseEmvQr(rawPayload)
  if (!nodes || !Number.isSafeInteger(amountCents) || amountCents <= 0) return null
  const amount = (amountCents / 100).toFixed(2)
  if (amount.length > 13) return null
  const fields = nodes.filter(node => node.tag !== '63')
  const set = (tag: string, value: string) => {
    const field = fields.find(node => node.tag === tag)
    if (field) field.value = value
    else {
      const next = fields.findIndex(node => node.tag > tag)
      fields.splice(next === -1 ? fields.length : next, 0, { tag, value })
    }
  }
  set('01', '12')
  set('54', amount)
  const payload = fields.map(({ tag, value }) => `${tag}${String(value.length).padStart(2, '0')}${value}`).join('') + '6304'
  return payload + crc16(payload)
}

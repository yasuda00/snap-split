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

export function parseEmvQr(rawPayload: string): EmvNode[] | null {
  const nodes: EmvNode[] = []
  const seen = new Set<string>()
  for (let offset = 0; offset < rawPayload.length;) {
    const header = rawPayload.slice(offset, offset + 4)
    if (!/^\d{4}$/.test(header)) return null
    const tag = header.slice(0, 2)
    const length = Number(header.slice(2))
    const end = offset + 4 + length
    if (!length || end > rawPayload.length || seen.has(tag)) return null
    const value = rawPayload.slice(offset + 4, end)
    if (tag === '63' && (end !== rawPayload.length || !/^[\dA-F]{4}$/.test(value) || crc16(rawPayload.slice(0, end - 4)) !== value)) return null
    nodes.push({ tag, value })
    seen.add(tag)
    offset = end
  }
  return nodes[0]?.tag === '00' && nodes[0].value === '01' && seen.has('63') ? nodes : null
}

export function isDuitNowEmv(raw: string): boolean {
  const nodes = parseEmvQr(raw)
  return !!nodes?.some(({ tag, value }) => tag === '53' && value === '458')
    && nodes.some(({ tag, value }) => tag === '58' && value === 'MY')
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

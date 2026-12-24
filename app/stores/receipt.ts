import { defineStore } from 'pinia'
import type { ReceiptParseResult } from '#shared/schemas/receipt'

export const useReceiptStore = defineStore('receipt', {
  state: () => ({ draft: null as ReceiptParseResult | null }),
})

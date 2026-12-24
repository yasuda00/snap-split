<script setup lang="ts">
import { Copy } from '@lucide/vue'
import { Button } from '~/components/ui/button'
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from '~/components/ui/drawer'
import { formatRinggit } from '~/lib/receipt-money'
import { guestPaymentToken, savedGuestProfile } from '~/lib/split-guest'
import { compressReceiptPhoto, receiptPhotoTypes } from '~/lib/receipt-photo'
import type { ParticipantShare } from '#shared/schemas/receipt'
import type { SettlementLine } from '#shared/schemas/settlement'
import type { Presence } from '~/composables/useLiveblocksRoom'

type Share = ParticipantShare & { nickname: string, lines: SettlementLine[], paymentCents: number | null, status: 'paid' | 'unpaid', legacyReportedPaid: boolean, paymentRefTail: string | null }
const props = defineProps<{ slug: string, roomUrl: string, room: { currency: string, duitnowQrDataUrl: string | null, duitnowIdLabel: string | null, shares: Share[] } }>()
const emit = defineEmits<{ activity: [activity: Presence['activity']], verified: [guestId: string, paymentRefTail: string | null], reload: [] }>()
const guestId = ref<string>()
const paymentToken = shallowRef<string>()
const verifying = ref(false)
const receiptError = ref('')
const selected = ref<string>()
const open = ref(false)
const notice = ref('')
const shares = computed(() => props.room.shares)
const share = computed(() => shares.value.find(person => person.guestId === selected.value))
watchEffect(() => {
  const own = shares.value.find(person => person.guestId === guestId.value)
  const viewingQr = open.value && props.room.duitnowQrDataUrl && (share.value?.paymentCents ?? 0) > 0
  emit('activity', own?.status === 'paid' ? 'paid' : viewingQr ? 'viewing_qr' : 'claiming')
})
const formatter = computed(() => new Intl.NumberFormat('en-MY', {
  style: 'currency', currency: props.room.currency, minimumFractionDigits: 2, maximumFractionDigits: 2,
}))
const receiptAmount = (cents: number) => formatter.value.format(cents / 100)
const paymentAmount = (person: Share) => person.paymentCents === null ? receiptAmount(person.totalCents) : formatRinggit(person.paymentCents)
const paymentStatus = (person: Share) => person.status === 'paid' ? 'Paid ✅' : person.legacyReportedPaid ? 'Previously reported · Not verified' : 'Unpaid'
const whatsapp = computed(() => {
  const text = ['SnapSplit · Settled bill', ...shares.value.map(person =>
    `${person.nickname.replace(/\s+/g, ' ')} — ${paymentAmount(person)} · ${paymentStatus(person)}`), '', props.roomUrl].join('\n')
  return `https://wa.me/?text=${encodeURIComponent(text)}`
})

onMounted(() => {
  guestId.value = savedGuestProfile()?.guestId
  if (guestId.value) {
    paymentToken.value = guestPaymentToken(props.slug, guestId.value)
    if (shares.value.some(person => person.guestId === guestId.value)) showShare(guestId.value)
  }
})

function showShare(id: string) {
  selected.value = id
  notice.value = ''
  receiptError.value = ''
  open.value = true
}

function pickReceipt(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file) void verifyReceipt(file)
}

async function verifyReceipt(file: File) {
  const person = share.value
  if (verifying.value || !person || person.status !== 'unpaid' || person.guestId !== guestId.value || !paymentToken.value) return
  receiptError.value = ''
  verifying.value = true
  try {
    const compressed = await compressReceiptPhoto(file).catch(() => null)
    if (!compressed) {
      receiptError.value = 'Could not open that image. Try another receipt photo.'
      return
    }
    const body = new FormData()
    body.set('image', compressed, compressed.type === 'image/webp' ? 'transfer.webp' : 'transfer.jpg')
    const result = await $fetch(`/api/rooms/${props.slug}/verify-slip`, {
      method: 'POST', body, headers: { 'x-guest-id': person.guestId, authorization: `Bearer ${paymentToken.value}` },
    })
    emit('verified', person.guestId, result.paymentRefTail)
  } catch (error) {
    const response = (error as { data?: { data?: { code?: string }, statusMessage?: string } }).data
    if (response?.data?.code === 'SLIP_SHARE_PAID') emit('reload')
    receiptError.value = response?.data?.code && response.statusMessage
      ? response.statusMessage : 'Could not check this receipt. Refresh the room before trying again.'
  } finally {
    verifying.value = false
  }
}

async function copy(value: string, label: string) {
  try {
    await navigator.clipboard.writeText(value)
    notice.value = `${label} copied.`
  } catch { notice.value = `Could not copy ${label.toLowerCase()}. Enter the displayed value in your bank app.` }
}

</script>

<template>
  <section class="mt-6 grid gap-3" aria-labelledby="settled-title">
    <h2 id="settled-title" class="text-xl font-semibold">Settled bill</h2>
    <ul class="grid gap-2">
      <li v-for="person in shares" :key="person.guestId">
        <button type="button" class="flex min-h-14 w-full items-center justify-between gap-3 rounded-lg border bg-card p-3 text-left hover:bg-accent" @click="showShare(person.guestId)">
          <strong class="min-w-0 break-words">{{ person.nickname }}</strong>
          <span class="text-right tabular-nums">{{ paymentAmount(person) }}<br><small>{{ paymentStatus(person) }}</small></span>
        </button>
      </li>
    </ul>
    <Button as-child variant="outline" class="justify-self-start">
      <a :href="whatsapp" target="_blank" rel="noopener noreferrer">Share to WhatsApp</a>
    </Button>
  </section>

  <Drawer v-model:open="open">
    <DrawerContent v-if="share" class="max-h-[90dvh] overflow-y-auto">
      <div class="mx-auto w-full max-w-md pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <DrawerHeader>
          <DrawerTitle>{{ share.nickname }}’s breakdown</DrawerTitle>
          <DrawerDescription>Final share from the settled bill.</DrawerDescription>
        </DrawerHeader>
        <div class="grid gap-3 px-4">
          <ul v-if="share.lines.length" class="grid gap-1 text-sm">
            <li v-for="line in share.lines" :key="line.itemId" class="flex justify-between gap-3">
              <span>{{ line.name }}</span><span class="shrink-0 tabular-nums">{{ receiptAmount(line.cents) }}</span>
            </li>
          </ul>
          <p v-else class="text-sm text-muted-foreground">No claimed items.</p>
          <p class="flex justify-between gap-3 text-sm"><span>Tax, service, discounts & rounding</span><span class="shrink-0">{{ receiptAmount(share.extraCents) }}</span></p>
          <p v-if="room.currency !== 'MYR'" class="flex justify-between gap-3 text-sm"><span>Receipt currency total</span><span>{{ receiptAmount(share.totalCents) }}</span></p>
          <p class="flex justify-between gap-3 border-t pt-3 font-semibold"><span>{{ share.totalCents < 0 ? 'Credit' : 'Total' }}</span><span class="tabular-nums">{{ paymentAmount(share) }}</span></p>
          <p v-if="share.status === 'paid'" class="font-medium">Paid ✅ <span v-if="share.paymentRefTail">· #...{{ share.paymentRefTail }}</span></p>
          <template v-else-if="(share.paymentCents ?? 0) > 0">
            <div v-if="room.duitnowQrDataUrl" class="grid justify-items-center gap-2 rounded-lg border bg-white p-3 text-black">
              <img :src="room.duitnowQrDataUrl" width="224" height="224" class="h-auto max-h-64 w-56 max-w-full object-contain" alt="Original host DuitNow QR">
            </div>
            <p v-else class="text-sm text-muted-foreground">No DuitNow QR image is available for this room.</p>
            <div class="flex flex-wrap gap-2">
              <Button variant="outline" class="rounded-full" @click="copy(((share.paymentCents ?? 0) / 100).toFixed(2), 'Amount')"><Copy aria-hidden="true" /> Copy {{ paymentAmount(share) }}</Button>
              <Button v-if="room.duitnowIdLabel" variant="outline" class="rounded-full" @click="copy(room.duitnowIdLabel, 'DuitNow ID')"><Copy aria-hidden="true" /> Copy DuitNow ID</Button>
            </div>
            <p v-if="room.duitnowIdLabel" class="break-all text-sm">DuitNow ID: {{ room.duitnowIdLabel }}</p>
            <p v-if="room.duitnowQrDataUrl" class="text-sm text-muted-foreground">Scan the host’s QR or screenshot it for your bank app’s gallery scanner. Enter your share and check the recipient and amount before sending. If the amount is locked and doesn’t match, use the host’s DuitNow ID or ask the host how to pay.</p>
            <div v-if="share.guestId === guestId && paymentToken" class="grid gap-2">
              <label class="grid gap-2 rounded-lg border border-dashed p-3 text-sm font-semibold" @dragover.prevent @drop.prevent="($event.dataTransfer?.files[0] && verifyReceipt($event.dataTransfer.files[0]))">
                Upload Receipt to Auto-Verify
                <input type="file" :accept="receiptPhotoTypes" class="w-full text-sm" :disabled="verifying" aria-describedby="slip-help slip-error" @change="pickReceipt">
              </label>
              <p id="slip-help" class="text-xs text-muted-foreground">After paying, drop a receipt image here or choose a file. The image is sent to Google Gemini for a receipt check, not to your bank. Don’t pay again if you’ve already transferred.</p>
              <p v-if="verifying" role="status" class="text-sm">Checking transfer receipt…</p>
              <p id="slip-error" role="alert" class="text-sm text-destructive">{{ receiptError }}</p>
            </div>
            <p v-else class="text-sm text-muted-foreground">To upload a receipt for this share, use the browser that joined the room as {{ share.nickname }}.</p>
          </template>
          <p class="text-sm" role="status">{{ notice }}</p>
          <Button variant="outline" @click="open = false">Close</Button>
        </div>
      </div>
    </DrawerContent>
  </Drawer>
</template>

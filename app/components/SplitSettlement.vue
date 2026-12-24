<script setup lang="ts">
import { Button } from '~/components/ui/button'
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from '~/components/ui/drawer'
import { formatRinggit } from '~/lib/receipt-money'
import { guestPaymentToken, savedGuestProfile } from '~/lib/split-guest'
import type { ParticipantShare } from '#shared/schemas/receipt'
import type { SettlementLine } from '#shared/schemas/settlement'
import type { Presence } from '~/composables/useLiveblocksRoom'

type Share = ParticipantShare & { nickname: string, lines: SettlementLine[], paymentCents: number | null, paid: boolean }
const props = defineProps<{ slug: string, roomUrl: string, room: { currency: string, duitnowQrDataUrl: string | null, shares: Share[] } }>()
const emit = defineEmits<{ activity: [activity: Presence['activity']], paid: [update: { guestId: string, paid: boolean }] }>()
const guestId = ref<string>()
const selected = ref<string>()
const open = ref(false)
const busy = ref(false)
const notice = ref('')
const shares = computed(() => props.room.shares)
const share = computed(() => shares.value.find(person => person.guestId === selected.value))
const paymentToken = computed(() => guestId.value && guestPaymentToken(props.slug, guestId.value))
const canMarkPaid = computed(() => share.value?.guestId === guestId.value && !!paymentToken.value)
watchEffect(() => {
  const own = shares.value.find(person => person.guestId === guestId.value)
  const viewingQr = open.value && props.room.duitnowQrDataUrl && (share.value?.paymentCents ?? 0) > 0
  emit('activity', own?.paid ? 'paid' : viewingQr ? 'viewing_qr' : 'claiming')
})
const formatter = computed(() => new Intl.NumberFormat('en-MY', {
  style: 'currency', currency: props.room.currency, minimumFractionDigits: 2, maximumFractionDigits: 2,
}))
const receiptAmount = (cents: number) => formatter.value.format(cents / 100)
const paymentAmount = (person: Share) => person.paymentCents === null ? receiptAmount(person.totalCents) : formatRinggit(person.paymentCents)
const whatsapp = computed(() => {
  const text = ['SnapSplit · Settled bill', ...shares.value.map(person =>
    `${person.nickname.replace(/\s+/g, ' ')} — ${paymentAmount(person)} · ${person.paid ? 'Paid' : 'Unpaid'}`), '', props.roomUrl].join('\n')
  return `https://wa.me/?text=${encodeURIComponent(text)}`
})

onMounted(() => {
  guestId.value = savedGuestProfile()?.guestId
  if (guestId.value && shares.value.some(person => person.guestId === guestId.value)) showShare(guestId.value)
})

function showShare(id: string) {
  selected.value = id
  notice.value = ''
  open.value = true
}

async function copyAmount() {
  const cents = share.value?.paymentCents
  if (cents == null || cents < 0) return
  try {
    await navigator.clipboard.writeText((cents / 100).toFixed(2))
    notice.value = 'Amount copied.'
  } catch { notice.value = 'Could not copy. Enter the displayed RM amount manually.' }
}

async function togglePaid() {
  const person = share.value
  const token = paymentToken.value
  if (!person || !token || !canMarkPaid.value || busy.value) return
  busy.value = true
  notice.value = ''
  try {
    const updated = await $fetch(`/api/rooms/${props.slug}/paid`, {
      method: 'PATCH', body: { guestId: person.guestId, paymentToken: token, paid: !person.paid },
    })
    emit('paid', updated)
  } catch { notice.value = 'Could not update payment status. Try again.' }
  finally { busy.value = false }
}
</script>

<template>
  <section class="mt-6 grid gap-3" aria-labelledby="settled-title">
    <h2 id="settled-title" class="text-xl font-semibold">Settled bill</h2>
    <ul class="grid gap-2">
      <li v-for="person in shares" :key="person.guestId">
        <button type="button" class="flex min-h-14 w-full items-center justify-between gap-3 rounded-lg border bg-card p-3 text-left hover:bg-accent" @click="showShare(person.guestId)">
          <strong class="min-w-0 break-words">{{ person.nickname }}</strong>
          <span class="shrink-0 text-right tabular-nums">{{ paymentAmount(person) }}<br><small>{{ person.paid ? 'Paid' : 'Unpaid' }}</small></span>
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
          <DrawerDescription>Final share from the settled bill. Payment status is self-reported.</DrawerDescription>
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
          <img v-if="room.duitnowQrDataUrl && (share.paymentCents ?? 0) > 0" :src="room.duitnowQrDataUrl" width="192" height="192" class="mx-auto h-auto w-48 rounded-md bg-white p-2" alt="Host’s DuitNow QR code">
          <p v-else-if="(share.paymentCents ?? 0) > 0" class="text-sm text-muted-foreground">The host did not add a DuitNow QR.</p>
          <Button v-if="(share.paymentCents ?? 0) > 0" variant="outline" @click="copyAmount">Copy Exact Amount</Button>
          <Button v-if="canMarkPaid" variant="outline" :aria-pressed="share.paid" :disabled="busy" @click="togglePaid">I’ve Paid</Button>
          <p class="text-sm" role="status">{{ notice }}</p>
          <Button variant="outline" @click="open = false">Close</Button>
        </div>
      </div>
    </DrawerContent>
  </Drawer>
</template>

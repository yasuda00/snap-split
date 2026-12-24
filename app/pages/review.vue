<script setup lang="ts">
import { ArrowLeft, Plus, ReceiptText, Trash2 } from '@lucide/vue'
import { Button } from '~/components/ui/button'
import { Input } from '~/components/ui/input'
import { prepareDuitNowQr } from '~/lib/duitnow-qr'
import { CreateRoomSchema, DuitNowEmvSchema, DuitNowIdSchema, currencies, maxQrDataUrlLength, maxRoomItems, roomTotalCents, type Currency } from '#shared/schemas/room'

useSeoMeta({ title: 'Review receipt — SnapSplit' })
const store = useReceiptStore()
const receipt = computed(() => store.draft?.receipt)
const currency = ref<Currency>('MYR')
const items = ref((receipt.value?.items ?? []).map(({ id, name, qty, priceCents }) => ({
  id, name, qty, price: (priceCents / 100).toFixed(2),
})))
const qr = ref<string>()
const emv = ref<string>()
const duitnowId = ref('')
const rememberQr = ref(false)
const vaultKey = 'snap_host_payment_vault'
const compressing = ref(false)
const saving = ref(false)
const error = ref('')
const qrError = ref('')
const createdSlug = ref('')

const adjustments = computed(() => receipt.value ? ([
  ['Tax', receipt.value.taxCents],
  ['Service charge', receipt.value.serviceChargeCents],
  ['Rounding', receipt.value.roundingCents],
  ['Discount', -receipt.value.discountCents],
] as const).filter(([, amount]) => amount !== 0) : [])
const formatter = computed(() => new Intl.NumberFormat('en-MY', {
  style: 'currency', currency: currency.value, maximumFractionDigits: 2,
}))
const format = (amount: number) => formatter.value.format(amount / 100)
const payload = computed(() => receipt.value && ({
  merchantName: receipt.value.merchantName,
  taxCents: receipt.value.taxCents,
  serviceChargeCents: receipt.value.serviceChargeCents,
  roundingCents: receipt.value.roundingCents,
  discountCents: receipt.value.discountCents,
  currency: currency.value,
  duitnowQrDataUrl: qr.value,
  duitnowEmvPayload: emv.value,
  duitnowIdLabel: duitnowId.value.trim() || undefined,
  items: items.value.map(({ id, name, qty, price }) => ({
    id, name, qty, priceCents: /^\d+(?:\.\d{1,2})?$/.test(String(price)) ? Math.round(Number(price) * 100) : NaN,
  })),
}))
const total = computed(() => payload.value ? roomTotalCents(payload.value) : NaN)

onMounted(() => {
  try {
    const saved = JSON.parse(localStorage.getItem(vaultKey) ?? 'null')
    if (!saved || typeof saved.duitnowQrDataUrl !== 'string' || saved.duitnowQrDataUrl.length > maxQrDataUrlLength
      || !/^data:image\/webp;base64,UklGR[A-Za-z0-9+/]{15,}={0,2}$/.test(saved.duitnowQrDataUrl)) return
    qr.value = saved.duitnowQrDataUrl
    emv.value = DuitNowEmvSchema.safeParse(saved.duitnowEmvPayload).data
    duitnowId.value = DuitNowIdSchema.safeParse(saved.duitnowIdLabel).data ?? ''
    rememberQr.value = true
  } catch { /* Device storage is optional. */ }
})

watch([qr, emv, duitnowId, rememberQr], () => {
  if (!import.meta.client) return
  try {
    if (rememberQr.value && qr.value) {
      localStorage.setItem(vaultKey, JSON.stringify({
        duitnowQrDataUrl: qr.value, duitnowEmvPayload: emv.value ?? null, duitnowIdLabel: duitnowId.value.trim() || null,
      }))
    } else localStorage.removeItem(vaultKey)
  } catch {
    if (rememberQr.value) qrError.value = 'This browser could not remember the QR.'
  }
})

function addItem() {
  items.value.push({ id: crypto.randomUUID(), name: '', qty: 1, price: '' })
}

async function uploadQr(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || compressing.value) return
  qrError.value = ''
  compressing.value = true
  try {
    const prepared = await prepareDuitNowQr(file)
    qr.value = prepared.dataUrl
    emv.value = prepared.payload
    duitnowId.value = ''
    if (!emv.value) qrError.value = 'Could not read a MYR payment code. Guests will see the uploaded QR image without an auto-filled amount.'
  } catch {
    qrError.value = 'Could not prepare the QR image. Try a tightly cropped PNG, JPG, or WebP.'
  } finally {
    compressing.value = false
  }
}

async function createRoom() {
  if (saving.value || compressing.value || createdSlug.value) return
  error.value = ''
  const parsed = CreateRoomSchema.safeParse(payload.value)
  if (!parsed.success) {
    error.value = `Check that each item has a name, a valid line price and a whole quantity. Add at least one item (up to ${maxRoomItems} individual items) and check that the total is valid.`
    return
  }
  saving.value = true
  try {
    const { slug } = await $fetch('/api/rooms', { method: 'POST', body: parsed.data, retry: 0 })
    createdSlug.value = slug
    await navigateTo(`/split/${slug}`)
  } catch {
    error.value = createdSlug.value ? 'Room created, but the link did not open.' : 'Could not create the room. Please try again.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="makan-shell">
    <header class="makan-header makan-width">
      <NuxtLink to="/" class="makan-brand"><span class="brand-mark"><ReceiptText aria-hidden="true" /></span> SnapSplit</NuxtLink>
      <span class="header-note">The makan bill splitter</span>
    </header>
    <main class="makan-width review-wrap">
      <Button as-child variant="outline">
        <NuxtLink to="/"><ArrowLeft aria-hidden="true" data-icon="inline-start" /> Back to scan</NuxtLink>
      </Button>
      <h1>Review receipt</h1>
      <template v-if="receipt && store.draft">
        <p v-if="store.draft.checksumMatch === false" class="review-warning rounded-md border border-amber-300 bg-amber-50 p-3" role="alert">
          The scanned amounts do not match the printed total. Check the items before creating the room.
        </p>
        <p v-else class="review-status">Check the items against your receipt before sharing.</p>
        <form class="review-paper" aria-labelledby="review-merchant" @submit.prevent="createRoom">
          <h2 id="review-merchant">{{ receipt.merchantName || 'Scanned receipt' }}</h2>
          <fieldset class="min-w-0" :disabled="saving || Boolean(createdSlug)">
            <label class="mt-4 grid w-fit gap-1 text-sm font-medium">
              Currency
              <select v-model="currency" class="h-9 rounded-md border bg-background px-3">
                <option v-for="code in currencies" :key="code" :value="code">{{ code }}</option>
              </select>
            </label>
            <p class="review-status mt-3">Use the full line price for all units. Changing currency does not convert amounts.</p>
            <ul class="my-4 grid gap-3 border-y border-dashed py-4">
              <li v-for="(item, i) in items" :key="item.id" class="grid grid-cols-[minmax(0,1fr)_5rem_auto] items-end gap-2 sm:grid-cols-[minmax(0,1fr)_6rem_5rem_auto]">
                <label class="col-span-full grid gap-1 text-sm sm:col-span-1">
                  Item name
                  <Input v-model="item.name" required maxlength="200" />
                </label>
                <label class="grid gap-1 text-sm">
                  Line price
                  <Input v-model="item.price" inputmode="decimal" required />
                </label>
                <label class="grid gap-1 text-sm">
                  Qty
                  <Input v-model.number="item.qty" type="number" min="1" :max="maxRoomItems" step="1" required />
                </label>
                <Button type="button" variant="outline" size="icon" :aria-label="`Remove item ${i + 1}`" @click="items.splice(i, 1)">
                  <Trash2 aria-hidden="true" />
                </Button>
              </li>
              <li v-if="!items.length" class="review-status">No items yet.</li>
            </ul>
            <Button type="button" variant="outline" :disabled="items.length >= maxRoomItems" @click="addItem">
              <Plus aria-hidden="true" /> Add item
            </Button>
            <dl v-if="adjustments.length" class="review-adjustments mt-4">
              <div v-for="[label, amount] in adjustments" :key="label"><dt>{{ label }}</dt><dd>{{ format(amount) }}</dd></div>
            </dl>
            <p class="paper-total mt-4"><span>Printed total</span><span>{{ format(receipt.grandTotalCents) }}</span></p>
            <p class="paper-total"><strong>Room total</strong><strong>{{ Number.isFinite(total) ? format(total) : '—' }}</strong></p>
            <div class="mt-5 grid gap-2 border-t pt-4">
              <label class="grid gap-1 text-sm font-medium">
                DuitNow QR (optional)
                <input type="file" accept="image/png,image/jpeg,image/webp" class="w-full rounded-md border p-2" :disabled="compressing" @change="uploadQr">
              </label>
              <p v-if="compressing" role="status" class="review-status">Preparing QR image…</p>
              <p v-if="qrError" role="alert" class="review-warning text-sm">{{ qrError }}</p>
              <div v-if="qr" class="flex flex-wrap items-start gap-3">
                <img :src="qr" alt="Uploaded DuitNow QR preview" class="max-h-40 max-w-40 bg-white object-contain" />
                <Button type="button" variant="outline" :disabled="compressing" @click="qr = undefined; emv = undefined; duitnowId = ''; rememberQr = false; qrError = ''">Remove QR</Button>
              </div>
              <label v-if="qr" class="grid gap-1 text-sm font-medium">
                DuitNow ID (optional, shared with anyone who has the settled room link)
                <Input v-model="duitnowId" maxlength="80" autocomplete="off" placeholder="Enter your DuitNow ID" />
              </label>
              <label v-if="qr" class="flex min-h-10 items-center gap-2 text-sm">
                <input v-model="rememberQr" type="checkbox" class="size-4 accent-primary">
                Remember my DuitNow QR on this phone
              </label>
            </div>
          </fieldset>
          <p v-if="error" role="alert" class="review-warning mt-3 text-sm">{{ error }}</p>
          <Button v-if="createdSlug" as-child class="mt-4 w-full">
            <NuxtLink :to="`/split/${createdSlug}`">Open split room</NuxtLink>
          </Button>
          <Button v-else type="submit" class="mt-4 w-full" :disabled="saving || compressing || !items.length">
            {{ saving ? 'Creating room…' : 'Create split room' }}
          </Button>
        </form>
      </template>
      <p v-else>No receipt to review yet. Go back to scan a photo or try the sample.</p>
    </main>
  </div>
</template>

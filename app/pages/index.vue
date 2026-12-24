<script setup lang="ts">
import { ArrowUpRight, Camera, ImagePlus, ReceiptText } from '@lucide/vue'
import { Button } from '~/components/ui/button'
import { compressReceiptPhoto } from '~/lib/receipt-photo'
import { formatRinggit } from '~/lib/receipt-money'
import sampleReceipt from '~/lib/sample-receipt.json'
import type { ReceiptParseResult } from '#shared/schemas/receipt'
import { receiptChecksumMatches } from '#shared/utils/receipt-checksum'

useSeoMeta({ title: 'SnapSplit — Makan first. Split later.', description: 'Scan a Malaysian makan receipt and check the bill before you split it.' })

const camera = useTemplateRef<HTMLInputElement>('camera')
const gallery = useTemplateRef<HTMLInputElement>('gallery')
const store = useReceiptStore()
const busy = ref(false)
const message = ref('')
const status = ref('')

async function trySample() {
  if (busy.value) return
  const receipt = structuredClone(sampleReceipt)
  store.draft = { receipt, checksumMatch: receiptChecksumMatches(receipt) }
  await navigateTo('/review')
}

async function scanPhoto(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || busy.value) return
  busy.value = true
  message.value = ''
  status.value = 'Preparing photo…'
  try {
    const compressed = await compressReceiptPhoto(file).catch(() => null)
    if (!compressed) {
      message.value = 'Could not open that photo. Try a JPEG or PNG, or use the sample.'
      return
    }
    status.value = 'Reading receipt…'
    const body = new FormData()
    body.set('image', compressed, 'receipt.webp')
    store.draft = await $fetch<ReceiptParseResult>('/api/receipt/parse', { method: 'POST', body, retry: 0 })
    await navigateTo('/review')
  } catch (error) {
    const failure = error as { statusCode?: number, data?: { data?: { code?: string } } }
    if (failure.statusCode === 429 || failure.data?.data?.code === 'RECEIPT_RATE_LIMITED') {
      message.value = 'Scan limit reached. Try the Sample Mamak Receipt or come back later.'
    } else if (failure.statusCode === 503) {
      message.value = 'Photo scanning is unavailable right now. You can still try the Sample Mamak Receipt.'
    } else if (failure.statusCode === 413) {
      message.value = 'This photo is too large. Try a smaller photo or use the sample receipt.'
    } else if (failure.statusCode === 422) {
      message.value = 'Could not read the bill. Try a clearer photo with the total in frame.'
    } else {
      message.value = 'Could not scan this photo. Try again or use the sample receipt.'
    }
  } finally {
    busy.value = false
    status.value = ''
  }
}
</script>

<template>
  <div class="makan-shell">
    <header class="makan-header makan-width">
      <NuxtLink to="/" class="makan-brand"><span class="brand-mark"><ReceiptText aria-hidden="true" /></span> SnapSplit</NuxtLink>
      <span class="header-note">The makan bill splitter</span>
    </header>

    <main class="makan-width hero-grid">
      <section aria-labelledby="hero-title" class="hero-copy">
        <h1 id="hero-title">Makan first.<br>Split later.</h1>
        <p class="hero-description">Snap the bill and check what everyone ordered. From nasi kandar to teh ais, every sen counts.</p>
        <input ref="camera" aria-label="Receipt camera" type="file" accept="image/*" capture="environment" hidden @change="scanPhoto">
        <input ref="gallery" aria-label="Receipt photo" type="file" accept="image/*" hidden @change="scanPhoto">
        <div class="photo-actions">
          <Button size="lg" type="button" :disabled="busy" @click="camera?.click()"><Camera aria-hidden="true" data-icon="inline-start" /> Take photo</Button>
          <Button size="lg" type="button" variant="outline" :disabled="busy" @click="gallery?.click()"><ImagePlus aria-hidden="true" data-icon="inline-start" /> Upload photo</Button>
        </div>
        <p class="photo-note">Photos are sent to Gemini to read, not saved by SnapSplit.</p>
        <p role="status" class="scan-status">{{ status }}</p>
        <p role="alert" class="scan-error">{{ message }}</p>
        <div class="sample-action">
          <p>No receipt handy?</p>
          <Button size="lg" variant="secondary" type="button" :disabled="busy" @click="trySample">
            Try Sample Mamak Receipt <ArrowUpRight aria-hidden="true" data-icon="inline-end" />
          </Button>
        </div>
      </section>

      <figure class="receipt-counter" aria-labelledby="sample-caption">
        <div class="receipt-paper">
          <div class="paper-heading">
            <ReceiptText aria-hidden="true" />
            <strong>{{ sampleReceipt.merchantName }}</strong>
            <span>Meja 07 / Dine-in</span>
          </div>
          <ul class="paper-lines">
            <li v-for="item in sampleReceipt.items" :key="item.id"><span>{{ item.qty }} × {{ item.name }}</span><span>{{ formatRinggit(item.priceCents) }}</span></li>
            <li><span>Service tax (6%)</span><span>{{ formatRinggit(sampleReceipt.taxCents) }}</span></li>
            <li><span>Cash rounding</span><span>{{ formatRinggit(sampleReceipt.roundingCents) }}</span></li>
          </ul>
          <p class="paper-total"><strong>Jumlah</strong><strong>{{ formatRinggit(sampleReceipt.grandTotalCents) }}</strong></p>
          <p class="paper-thanks">Terima kasih!</p>
        </div>
        <figcaption id="sample-caption">Illustrative mamak receipt</figcaption>
      </figure>
    </main>
    <footer class="makan-width makan-footer"><span>Made for makan together.</span><span>Malaysia · MYR</span></footer>
  </div>
</template>

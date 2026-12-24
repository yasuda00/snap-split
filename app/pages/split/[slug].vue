<script setup lang="ts">
import { ReceiptText } from '@lucide/vue'
import { Button } from '~/components/ui/button'
import SplitSettlement from '~/components/SplitSettlement.vue'

useSeoMeta({ title: 'Split room — SnapSplit' })
const route = useRoute()
const slug = computed(() => String(route.params.slug))
const { data: room, error } = await useFetch(() => `/api/rooms/${slug.value}`)
let checking = false
async function reloadRoom() {
  if (checking) return
  checking = true
  const current = slug.value
  try {
    const updated = await $fetch(`/api/rooms/${current}`)
    if (slug.value === current && updated.status === 'settled') room.value = updated
  } catch { /* Keep the live view until Neon confirms settlement. */ }
  finally { checking = false }
}
const total = computed(() => room.value && new Intl.NumberFormat('en-MY', {
  style: 'currency', currency: room.value.currency, maximumFractionDigits: 2,
}).format(room.value.grandTotalCents / 100))
</script>

<template>
  <div class="makan-shell">
    <header class="makan-header makan-width">
      <NuxtLink to="/" class="makan-brand"><span class="brand-mark"><ReceiptText aria-hidden="true" /></span> SnapSplit</NuxtLink>
    </header>
    <main class="makan-width review-wrap">
      <h1>Split room</h1>
      <section v-if="room" class="review-paper" aria-labelledby="split-merchant">
        <h2 id="split-merchant">{{ room.merchantName || 'Receipt' }}</h2>
        <p class="review-status mt-2">Room code: <strong>{{ slug }}</strong></p>
        <p class="paper-total mt-4"><strong>Room total</strong><strong>{{ total }}</strong></p>
      </section>
      <SplitSettlement v-if="room?.status === 'settled'" :key="slug" :slug="slug" :room="room" />
      <ClientOnly v-else-if="room?.status === 'open'">
        <LazySplitRoomLive :key="slug" :slug="slug" :receipt="room" @reload="reloadRoom" />
        <template #fallback><p class="review-status mt-4">Loading split room…</p></template>
      </ClientOnly>
      <p v-else-if="error" role="alert" class="review-warning">
        {{ error.statusCode === 404 ? 'Room not found.' : 'Could not load this room.' }}
      </p>
      <Button v-if="!room && error" as-child variant="outline" class="mt-4"><NuxtLink to="/">Back to scan</NuxtLink></Button>
    </main>
  </div>
</template>

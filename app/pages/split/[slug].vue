<script setup lang="ts">
import { MessageCircle, QrCode, ReceiptText, Share2 } from '@lucide/vue'
import { renderSVG } from 'uqr'
import { toast } from 'vue-sonner'
import 'vue-sonner/style.css'
import { Button } from '~/components/ui/button'
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle, DrawerTrigger } from '~/components/ui/drawer'
import { Toaster } from '~/components/ui/sonner'
import SplitSettlement from '~/components/SplitSettlement.vue'

const origin = useRequestURL().origin
const route = useRoute()
const router = useRouter()
const slug = computed(() => String(route.params.slug))
const roomUrl = computed(() => new URL(router.resolve({ path: route.path }).href, origin).href)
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

const previewTitle = computed(() => `${room.value?.merchantName || 'Split room'} — SnapSplit`)
const previewDescription = computed(() => {
  if (!room.value) return undefined
  const count = room.value.items.length
  return `${total.value} total · ${count} ${count === 1 ? 'item' : 'items'} · Join the split on SnapSplit.`
})
useSeoMeta({
  title: () => previewTitle.value,
  ogTitle: () => previewTitle.value,
  ogDescription: () => previewDescription.value,
  ogType: 'website',
  ogUrl: () => roomUrl.value,
})

const inviteText = 'Join my split room on SnapSplit:'
const whatsappUrl = computed(() => `https://wa.me/?text=${encodeURIComponent(`${inviteText} ${roomUrl.value}`)}`)
const tableQr = computed(() => renderSVG(roomUrl.value, { border: 4 }))

async function inviteFriends() {
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
    || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
  if (mobile && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: previewTitle.value, text: inviteText, url: roomUrl.value })
      return
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return
    }
  }

  try {
    await navigator.clipboard.writeText(roomUrl.value)
    toast.success('Room link copied')
  } catch {
    toast.error('Could not copy the link. Copy it from the address bar instead.')
  }
}
</script>

<template>
  <div class="makan-shell">
    <header class="makan-header makan-width">
      <NuxtLink to="/" class="makan-brand"><span class="brand-mark"><ReceiptText aria-hidden="true" /></span> SnapSplit</NuxtLink>
    </header>
    <main class="makan-width review-wrap">
      <h1>Split room</h1>
      <section v-if="room" aria-labelledby="share-room" class="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-background p-3">
        <h2 id="share-room" class="text-sm font-semibold">Share Room</h2>
        <div class="flex flex-wrap gap-2">
          <Drawer>
            <DrawerTrigger as-child>
              <Button type="button" size="sm" variant="outline"><QrCode aria-hidden="true" /> Table QR</Button>
            </DrawerTrigger>
            <DrawerContent class="overflow-y-auto">
              <DrawerHeader class="text-center">
                <DrawerTitle>Table QR</DrawerTitle>
                <DrawerDescription>Scan with your phone camera to join this split room.</DrawerDescription>
              </DrawerHeader>
              <div class="mx-auto mb-4 w-56 max-w-[90%] rounded-lg bg-white" role="img" aria-label="QR code for this split room" v-html="tableQr" />
              <DrawerClose as-child>
                <Button type="button" variant="outline" class="mx-auto mb-6">Done</Button>
              </DrawerClose>
            </DrawerContent>
          </Drawer>
          <Button type="button" size="sm" @click="inviteFriends"><Share2 aria-hidden="true" /> Invite Friends</Button>
          <Button as-child size="sm" variant="outline">
            <a :href="whatsappUrl" target="_blank" rel="noopener noreferrer"><MessageCircle aria-hidden="true" /> WhatsApp</a>
          </Button>
        </div>
      </section>
      <section v-if="room" class="review-paper" aria-labelledby="split-merchant">
        <h2 id="split-merchant">{{ room.merchantName || 'Receipt' }}</h2>
        <p class="review-status mt-2">Room code: <strong>{{ slug }}</strong></p>
        <p class="paper-total mt-4"><strong>Room total</strong><strong>{{ total }}</strong></p>
      </section>
      <SplitSettlement v-if="room?.status === 'settled'" :key="slug" :slug="slug" :room-url="roomUrl" :room="room" />
      <ClientOnly v-else-if="room?.status === 'open'">
        <LazySplitRoomLive :key="slug" :slug="slug" :receipt="room" @reload="reloadRoom" />
        <template #fallback><p class="review-status mt-4">Loading split room…</p></template>
      </ClientOnly>
      <p v-else-if="error" role="alert" class="review-warning">
        {{ error.statusCode === 404 ? 'Room not found.' : 'Could not load this room.' }}
      </p>
      <Button v-if="!room && error" as-child variant="outline" class="mt-4"><NuxtLink to="/">Back to scan</NuxtLink></Button>
    </main>
    <Toaster />
  </div>
</template>

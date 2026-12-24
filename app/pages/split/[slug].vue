<script setup lang="ts">
import { MessageCircle, QrCode, ReceiptText, Share2 } from '@lucide/vue'
import { renderSVG } from 'uqr'
import { toast } from 'vue-sonner'
import 'vue-sonner/style.css'
import { Button } from '~/components/ui/button'
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle, DrawerTrigger } from '~/components/ui/drawer'
import { Toaster } from '~/components/ui/sonner'
import { Avatar, AvatarFallback } from '~/components/ui/avatar'
import SplitGuestDrawer from '~/components/SplitGuestDrawer.vue'
import { useLiveblocksRoom, type Presence, type TableEvent } from '~/composables/useLiveblocksRoom'
import { saveGuestProfile, savedGuestProfile } from '~/lib/split-guest'
import { formatRinggit } from '~/lib/receipt-money'
import type { GuestProfile } from '#shared/schemas/guest'
import SplitSettlement from '~/components/SplitSettlement.vue'

definePageMeta({ key: route => String(route.params.slug) })

const origin = useRequestURL().origin
const route = useRoute()
const router = useRouter()
const slug = computed(() => String(route.params.slug))
const roomUrl = computed(() => new URL(router.resolve({ path: route.path }).href, origin).href)
const { data: room, error } = await useFetch(() => `/api/rooms/${slug.value}`)
let readRevision = 0
onBeforeUnmount(() => { readRevision++ })
async function reloadRoom() {
  const revision = ++readRevision
  const current = slug.value
  try {
    const updated = await $fetch(`/api/rooms/${current}`)
    if (revision === readRevision && slug.value === current && updated.status === 'settled') {
      const previous = room.value
      room.value = updated
      if (previous?.status === 'settled') {
        const unpaid = new Set(previous.shares.filter(person => person.status === 'unpaid').map(person => person.guestId))
        for (const person of updated.shares) {
          if (person.status === 'paid' && unpaid.has(person.guestId)) celebratePayment(person)
        }
      }
    }
    return updated.status
  } catch { /* Keep the live view until Neon confirms settlement. */ }
}
const profile = shallowRef<GuestProfile>()
const mounted = ref(false)
const activity = ref<Presence['activity']>('claiming')
const nudges = shallowRef<ReadonlySet<string>>(new Set())
const nudgeTimers = new Map<string, ReturnType<typeof setTimeout>>()
const celebration = ref(0)
let celebrationTimer: ReturnType<typeof setTimeout> | undefined
function celebratePayment(person: { nickname: string, paymentCents: number | null }) {
  if (person.paymentCents === null) return
  toast.success(`💸 ${person.nickname} paid ${formatRinggit(person.paymentCents)}!`)
  celebration.value++
  clearTimeout(celebrationTimer)
  celebrationTimer = setTimeout(() => { celebration.value = 0 }, 1100)
}
function receiptVerified(guestId: string, paymentRefTail: string | null) {
  if (room.value?.status !== 'settled') return
  const person = room.value.shares.find(share => share.guestId === guestId)
  if (!person || person.status === 'paid') return
  room.value = {
    ...room.value,
    shares: room.value.shares.map(share => share === person ? { ...share, status: 'paid' as const, paymentRefTail } : share),
  }
  celebratePayment(person)
  void reloadRoom()
}
function showEvent(event: TableEvent) {
  if (event.type === 'PAYMENT_STATUS_CHANGED' || event.type === 'FRIEND_PAID') {
    void reloadRoom()
    return
  }
  const dish = room.value?.items.find(item => item.id === event.itemId)
  if (!dish) return
  toast.info(`🔔 Who ordered ${dish.name}?`, { id: `nudge-${dish.id}`, duration: 3000 })
  clearTimeout(nudgeTimers.get(dish.id))
  nudges.value = new Set([...nudges.value, dish.id])
  nudgeTimers.set(dish.id, setTimeout(() => {
    nudges.value = new Set([...nudges.value].filter(id => id !== dish.id))
    nudgeTimers.delete(dish.id)
  }, 3000))
}
const { room: liveRoom, status, connectionError, spotty, canUndo, isHost, others, reconnect, checkingPhase } = useLiveblocksRoom({
  slug: slug.value, profile, phase: computed(() => room.value?.status), activity, reload: reloadRoom, onEvent: showEvent,
})
function nudge(event: Extract<TableEvent, { type: 'NUDGE_ITEM' }>) {
  if (!isHost.value || status.value !== 'connected') return
  liveRoom.value?.broadcastEvent(event)
  showEvent(event)
}
onMounted(() => {
  profile.value = savedGuestProfile()
  mounted.value = true
})
function join(guest: GuestProfile) {
  saveGuestProfile(guest)
  profile.value = guest
}
onUnmounted(() => {
  nudgeTimers.forEach(timer => clearTimeout(timer))
  clearTimeout(celebrationTimer)
})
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
      <ul v-if="others.length" aria-label="Friends at the table" class="mb-3 flex flex-wrap gap-2">
        <li v-for="friend in others" :key="friend.connectionId" class="inline-flex min-w-0 max-w-full items-center gap-2 rounded-full border bg-card py-1 pr-3 pl-1">
          <Avatar class="size-8">
            <AvatarFallback class="text-xs font-semibold text-white" :style="{ backgroundColor: friend.info?.color }" aria-hidden="true">{{ friend.info?.nickname.slice(0, 2).toUpperCase() }}</AvatarFallback>
          </Avatar>
          <span class="min-w-0 text-xs">
            <strong class="block truncate">{{ friend.info?.nickname || 'Guest' }}</strong>
            <span v-if="friend.presence?.activity === 'viewing_qr'" class="flex items-center gap-1 text-muted-foreground"><QrCode class="size-3 motion-safe:animate-pulse" aria-hidden="true" /> Viewing QR...</span>
            <span v-else-if="friend.presence?.activity === 'paid'" class="block text-muted-foreground">Paid</span>
          </span>
        </li>
      </ul>
      <p v-if="spotty" role="status" class="sticky top-2 z-20 mb-3 w-fit rounded-full border bg-background px-3 py-2 text-sm shadow-sm">
        {{ room?.status === 'open' ? 'Spotty connection — taps saved offline, reconnecting...' : 'Spotty connection — reconnecting to the table...' }}
      </p>
      <div v-else-if="connectionError" role="alert" class="review-warning mb-3 flex flex-wrap items-center gap-2">
        {{ connectionError }} <Button type="button" variant="outline" size="sm" @click="reconnect">Retry</Button>
      </div>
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
      <SplitSettlement v-if="room?.status === 'settled'" :slug="slug" :room-url="roomUrl" :room="room" @activity="activity = $event" @verified="receiptVerified" @reload="reloadRoom" />
      <ClientOnly v-else-if="room?.status === 'open'">
        <SplitGuestDrawer v-if="mounted && !profile" @join="join" />
        <LazySplitRoomLive :slug="slug" :receipt="room" :profile="profile" :room="liveRoom" :connected="status === 'connected'" :checking-phase="checkingPhase"
          :connection-error="connectionError" :spotty="spotty" :is-host="isHost" :can-undo="canUndo" :nudged="nudges" @reload="reloadRoom" @nudge="nudge" />
        <template #fallback><p class="review-status mt-4">Loading split room…</p></template>
      </ClientOnly>
      <p v-else-if="error" role="alert" class="review-warning">
        {{ error.statusCode === 404 ? 'Room not found.' : 'Could not load this room.' }}
      </p>
      <Button v-if="!room && error" as-child variant="outline" class="mt-4"><NuxtLink to="/">Back to scan</NuxtLink></Button>
    </main>
    <Toaster />
    <span v-if="celebration" :key="celebration" aria-hidden="true" class="payment-burst pointer-events-none fixed bottom-24 left-1/2 z-[60] -translate-x-1/2 text-3xl">✦ 💸 ✦</span>
  </div>
</template>
<style scoped>
@media (prefers-reduced-motion: no-preference) {
  .payment-burst { animation: payment-burst 1.1s ease-out both; }
}
@keyframes payment-burst {
  0% { transform: translateY(12px) scale(.65); opacity: 0; }
  25% { opacity: 1; }
  100% { transform: translateY(-52px) scale(1.25); opacity: 0; }
}
</style>

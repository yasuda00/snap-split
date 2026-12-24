<script setup lang="ts">
import { createClient, LiveMap, type Status } from '@liveblocks/client'
import { useQuery } from '@tanstack/vue-query'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '~/components/ui/dialog'
import SplitGuestDrawer from '~/components/SplitGuestDrawer.vue'
import { formatRinggit } from '~/lib/receipt-money'
import { guestPaymentToken, saveGuestProfile, savedGuestProfile } from '~/lib/split-guest'
import { liveRoomId, type GuestProfile } from '#shared/schemas/guest'
import type { ReceiptLines } from '#shared/schemas/receipt'
import { calculateSplits } from '#shared/utils/split-math'

type Participant = Omit<GuestProfile, 'guestId'>
type Storage = { claims: LiveMap<string, string[]>, participants: LiveMap<string, Participant>, lockUntil: number }
type UserMeta = { id: string, info: Pick<GuestProfile, 'nickname' | 'color'> & { isHost: boolean } }

const props = defineProps<{ slug: string, receipt: ReceiptLines & { currency: string, status: string } }>()
const emit = defineEmits<{ reload: [] }>()
const profile = shallowRef<GuestProfile>()
const mounted = ref(false)
onMounted(() => {
  profile.value = savedGuestProfile()
  mounted.value = true
})
function join(guest: GuestProfile) {
  saveGuestProfile(guest)
  profile.value = guest
}

const status = ref<Status>('initial')
const connectionFailed = ref(false)
const isHost = ref(false)
const lockUntil = ref(0)
const now = ref(Date.now())
const locked = computed(() => lockUntil.value > now.value)
const settling = ref(false)
const confirmUnclaimed = ref(false)
const settleError = ref('')
const claims = shallowRef(new Map<string, string[]>())
const participants = shallowRef(new Map<string, Participant>())
const ready = ref(false)
const canClaim = computed(() => ready.value && status.value === 'connected' && !locked.value && props.receipt.status === 'open')
const canSettle = computed(() => canClaim.value && isHost.value && !settling.value)
let toggle: ((itemId: string) => void) | undefined
let reconnect: (() => void) | undefined
let settle: ((splitUnclaimed: boolean) => Promise<void>) | undefined

watch(locked, (value, _, onCleanup) => {
  if (!value) return
  const timer = window.setInterval(() => {
    emit('reload')
    now.value = Date.now()
  }, 1500)
  onCleanup(() => window.clearInterval(timer))
})

watch(profile, (guest, _, onCleanup) => {
  if (!guest) return
  const paymentToken = guestPaymentToken(props.slug, guest.guestId, true)
  const controller = new AbortController()
  const client = createClient<UserMeta>({
    authEndpoint: async () => {
      try {
        return await $fetch<{ token: string }>('/api/liveblocks-auth', {
          method: 'POST', body: { roomSlug: props.slug, ...guest, paymentToken }, signal: controller.signal,
        })
      } catch (error) {
        if (!controller.signal.aborted) {
          if ((error as { statusCode?: number }).statusCode === 409) emit('reload')
          else connectionFailed.value = true
        }
        return { error: 'forbidden', reason: 'Could not authorize this room' }
      }
    },
  })
  const { room, leave } = client.enterRoom<Record<string, never>, Storage>(liveRoomId(props.slug), {
    initialPresence: {},
    initialStorage: { claims: new LiveMap(), participants: new LiveMap(), lockUntil: 0 },
  })
  status.value = room.getStatus()
  reconnect = () => {
    connectionFailed.value = false
    room.disconnect()
    room.connect()
  }
  const subscriptions = [
    room.subscribe('status', next => { status.value = next }),
    room.subscribe('error', () => { connectionFailed.value = true }),
    room.events.self.subscribe(self => { isHost.value = self.info?.isHost === true }),
  ]
  isHost.value = room.getSelf()?.info?.isHost === true
  onCleanup(() => {
    controller.abort()
    subscriptions.forEach(unsubscribe => unsubscribe())
    toggle = undefined
    reconnect = undefined
    settle = undefined
    leave()
  })

  void room.getStorage().then(({ root }) => {
    if (controller.signal.aborted) return
    const sync = () => {
      claims.value = new Map(root.get('claims'))
      participants.value = new Map(root.get('participants'))
      now.value = Date.now()
      lockUntil.value = root.get('lockUntil') ?? 0
    }
    subscriptions.push(room.subscribe(root, sync, { isDeep: true }))
    const people = root.get('participants')
    const saved = people.get(guest.guestId)
    if (!saved || saved.nickname !== guest.nickname || saved.color !== guest.color) {
      people.set(guest.guestId, { nickname: guest.nickname, color: guest.color })
    }
    sync()
    ready.value = true
    settle = async splitUnclaimed => {
      if (!canSettle.value) return
      const liveClaims = root.get('claims')
      if (!splitUnclaimed && props.receipt.items.some(item => !liveClaims.get(item.id)?.some(id => people.has(id)))) {
        confirmUnclaimed.value = true
        return
      }
      confirmUnclaimed.value = false
      settleError.value = ''
      settling.value = true
      const lease = Date.now() + 30_000
      root.set('lockUntil', lease)
      try {
        // Wait for acknowledgment before reading the host's final snapshot.
        const deadline = Date.now() + 4000
        while (room.getStorageStatus() !== 'synchronized') {
          if (controller.signal.aborted || Date.now() >= deadline) throw new Error('Lock was not synchronized')
          await new Promise(resolve => setTimeout(resolve, 50))
        }
        if (controller.signal.aborted || root.get('lockUntil') !== lease) throw new Error('Lock changed')
        await $fetch(`/api/rooms/${props.slug}/settle`, {
          method: 'POST', timeout: 20_000, body: {
            claims: Object.fromEntries(liveClaims), splitUnclaimed,
            participants: Array.from(people, ([guestId, { nickname }]) => ({ guestId, nickname })),
          },
        })
        emit('reload')
      } catch (error) {
        if (controller.signal.aborted) return
        const code = (error as { statusCode?: number }).statusCode
        if (code && code < 500 && root.get('lockUntil') === lease) root.set('lockUntil', 0)
        emit('reload')
        if (code === 409) confirmUnclaimed.value = true
        else settleError.value = code === 503 ? 'MYR conversion is unavailable. Try again shortly.' : 'Could not settle the bill. Try again.'
      } finally {
        settling.value = false
      }
    }
    toggle = itemId => {
      if (!canClaim.value || root.get('lockUntil') > Date.now()) return
      const liveClaims = root.get('claims')
      // shortcut: simultaneous writes to one dish are last-write-wins; use per-guest keys if both taps must survive.
      const previous = liveClaims.get(itemId) ?? []
      const next = previous.includes(guest.guestId)
        ? previous.filter(id => id !== guest.guestId)
        : [...previous, guest.guestId]
      if (next.length) liveClaims.set(itemId, next)
      else liveClaims.delete(itemId)
    }
  }).catch(() => { if (!controller.signal.aborted) connectionFailed.value = true })
})

const dishes = computed(() => props.receipt.items.map(item => ({
  ...item,
  people: [...new Set(claims.value.get(item.id))].flatMap(id => {
    const person = participants.value.get(id)
    return person ? [{ ...person, id }] : []
  }),
})))
const unclaimed = computed(() => dishes.value.filter(item => !item.people.length).length)
const shares = computed(() => calculateSplits(props.receipt, Object.fromEntries(claims.value),
  Array.from(participants.value.keys(), guestId => ({ guestId }))))
const yourShare = computed(() => shares.value.find(share => share.guestId === profile.value?.guestId)?.totalCents ?? 0)
const foreign = computed(() => props.receipt.currency !== 'MYR')
const formatter = computed(() => new Intl.NumberFormat('en-MY', {
  style: 'currency', currency: props.receipt.currency, minimumFractionDigits: 2, maximumFractionDigits: 2,
}))
const { data: rate, isError: rateError } = useQuery({
  queryKey: computed(() => ['frankfurter', props.receipt.currency, 'MYR'] as const),
  enabled: foreign,
  queryFn: async ({ queryKey: [, base, symbols], signal }) => {
    const { rates } = await $fetch<{ rates: { MYR: number } }>('https://api.frankfurter.dev/v1/latest', {
      query: { base, symbols }, signal,
    })
    if (!Number.isFinite(rates?.MYR) || rates.MYR <= 0) throw new Error('MYR rate not available')
    return rates.MYR
  },
})
const convertedShare = computed(() => rate.value === undefined ? undefined : Math.round(yourShare.value * rate.value))
</script>

<template>
  <SplitGuestDrawer v-if="mounted && !profile" @join="join" />

  <Dialog v-model:open="confirmUnclaimed">
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Some items are unclaimed</DialogTitle>
        <DialogDescription>Split those items evenly among everyone who joined, or go back and finish claiming.</DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button variant="outline" @click="confirmUnclaimed = false">Go back</Button>
        <Button class="h-auto whitespace-normal" :disabled="!canSettle" @click="settle?.(true)">Split unclaimed items evenly among everyone</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>

  <section class="mt-6" aria-labelledby="split-dishes">
    <header class="flex flex-wrap items-center justify-between gap-2">
      <h2 id="split-dishes" class="text-xl font-semibold">Dishes</h2>
      <Badge v-if="ready" variant="secondary" role="status">Unclaimed items: {{ unclaimed }}</Badge>
    </header>
    <p v-if="connectionFailed" role="alert" class="review-warning mt-2">
      Could not connect to the live room.
      <Button type="button" variant="outline" size="sm" @click="reconnect?.()">Retry</Button>
    </p>
    <p v-else-if="profile && (!ready || status !== 'connected')" role="status" class="review-status mt-2">
      {{ ready ? 'Reconnecting to the room…' : 'Connecting to the room…' }}
    </p>
    <p v-else-if="locked || receipt.status === 'settled'" class="review-status mt-2">Claims are locked.</p>
    <p v-else-if="ready" class="review-status mt-2 text-sm">
      Tap a dish to claim or unclaim it. <Badge v-if="isHost" variant="outline">Host</Badge>
    </p>

    <ul class="mt-3 grid gap-2">
      <li v-for="item in dishes" :key="item.id">
        <button type="button"
          class="grid min-h-14 w-full gap-2 rounded-lg border bg-card p-3 text-left text-card-foreground enabled:hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 aria-pressed:border-primary aria-pressed:bg-primary/10"
          :aria-label="`Claim ${item.name}, ${formatter.format(item.priceCents / 100)}`"
          :aria-pressed="item.people.some(person => person.id === profile?.guestId)"
          :disabled="!canClaim" @click="toggle?.(item.id)">
          <span class="flex justify-between gap-3">
            <strong class="min-w-0 break-words">{{ item.name }}</strong>
            <span class="shrink-0 tabular-nums">{{ formatter.format(item.priceCents / 100) }}</span>
          </span>
          <span v-if="item.people.length" class="flex flex-wrap gap-1">
            <span v-for="person in item.people" :key="person.id" class="max-w-full truncate rounded-full px-2 py-0.5 text-xs font-semibold text-white" :style="{ backgroundColor: person.color }">{{ person.nickname }}</span>
          </span>
        </button>
      </li>
    </ul>
  </section>

  <p v-if="settleError" class="review-warning mt-2" role="alert">{{ settleError }}</p>

  <div v-if="ready" class="sticky bottom-0 z-10 mt-5 flex flex-wrap items-center justify-between gap-2 rounded-t-lg border bg-background p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-md" role="status">
    <strong class="tabular-nums">Your Share: {{ foreign ? formatter.format(yourShare / 100) : formatRinggit(yourShare) }}</strong>
    <Badge v-if="foreign && convertedShare !== undefined" variant="secondary">≈ {{ formatRinggit(convertedShare) }}</Badge>
    <span v-else-if="foreign && rateError" class="text-sm text-muted-foreground">MYR rate unavailable</span>
    <Button v-if="isHost" :disabled="!canSettle" @click="settle?.(false)">{{ settling ? 'Settling…' : 'Lock & Settle Bill' }}</Button>
  </div>
</template>

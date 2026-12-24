<script setup lang="ts">
import { Bell } from '@lucide/vue'
import { useQuery } from '@tanstack/vue-query'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '~/components/ui/dialog'
import type { Participant, SplitRoom, TableEvent } from '~/composables/useLiveblocksRoom'
import { formatRinggit } from '~/lib/receipt-money'
import { claimKey, readLiveClaims } from '#shared/utils/live-claims'
import type { GuestProfile } from '#shared/schemas/guest'
import type { ReceiptLines } from '#shared/schemas/receipt'
import { calculateSplits } from '#shared/utils/split-math'

const props = defineProps<{
  slug: string, receipt: ReceiptLines & { currency: string, status: string },
  profile?: GuestProfile, room?: SplitRoom, connected: boolean, connectionError: string,
  spotty: boolean, isHost: boolean, canUndo: boolean, checkingPhase: boolean, nudged: ReadonlySet<string>,
}>()
const emit = defineEmits<{ reload: [], nudge: [event: Extract<TableEvent, { type: 'NUDGE_ITEM' }>] }>()
const lockUntil = ref(0)
const now = ref(Date.now())
const locked = computed(() => lockUntil.value > now.value)
const settling = ref(false)
const confirmUnclaimed = ref(false)
const settleError = ref('')
const claims = shallowRef(new Map<string, string[]>())
const participants = shallowRef(new Map<string, Participant>())
const ready = ref(false)
const canClaim = computed(() => ready.value && !props.connectionError && !props.checkingPhase && !settling.value && !locked.value && props.receipt.status === 'open')
const canSettle = computed(() => canClaim.value && props.isHost && props.connected)
let toggle: ((itemId: string) => void) | undefined
let settle: ((splitUnclaimed: boolean) => Promise<void>) | undefined

function undo() {
  if (canClaim.value && props.canUndo && lockUntil.value <= Date.now()) props.room?.history.undo()
}
function onKeydown(event: KeyboardEvent) {
  if (!props.canUndo || !canClaim.value || confirmUnclaimed.value || event.defaultPrevented || event.repeat || event.isComposing
    || event.shiftKey || event.altKey || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'z'
    || (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable]'))) return
  event.preventDefault()
  undo()
}
onMounted(() => window.addEventListener('keydown', onKeydown))
onUnmounted(() => window.removeEventListener('keydown', onKeydown))

watch(locked, (value, _, onCleanup) => {
  if (!value) return
  const timer = window.setInterval(() => {
    emit('reload')
    now.value = Date.now()
  }, 1500)
  onCleanup(() => window.clearInterval(timer))
})

watch(() => props.room, (room, _, onCleanup) => {
  const guest = props.profile
  if (!guest || !room) return
  const controller = new AbortController()
  let unsubscribe: (() => void) | undefined
  onCleanup(() => {
    controller.abort()
    unsubscribe?.()
    ready.value = false
    toggle = undefined
    settle = undefined
  })

  void room.getStorage().then(({ root }) => {
    if (controller.signal.aborted) return
    const sync = () => {
      claims.value = readLiveClaims(root.get('claims'), root.get('taps'))
      participants.value = new Map(root.get('participants'))
      now.value = Date.now()
      lockUntil.value = root.get('lockUntil') ?? 0
    }
    unsubscribe = room.subscribe(root, sync, { isDeep: true })
    const people = root.get('participants')
    const saved = people.get(guest.guestId)
    if (!saved || saved.nickname !== guest.nickname || saved.color !== guest.color) {
      room.history.disable(() => people.set(guest.guestId, { nickname: guest.nickname, color: guest.color }))
    }
    sync()
    ready.value = true
    settle = async splitUnclaimed => {
      if (!canSettle.value) return
      const liveClaims = readLiveClaims(root.get('claims'), root.get('taps'))
      if (!splitUnclaimed && props.receipt.items.some(item => !liveClaims.get(item.id)?.some(id => people.has(id)))) {
        confirmUnclaimed.value = true
        return
      }
      confirmUnclaimed.value = false
      settleError.value = ''
      settling.value = true
      const lease = Date.now() + 30_000
      try {
        room.history.disable(() => root.set('lockUntil', lease))
        // Wait for acknowledgment before reading the host's final snapshot.
        const deadline = Date.now() + 4000
        while (room.getStorageStatus() !== 'synchronized') {
          if (controller.signal.aborted || Date.now() >= deadline) throw new Error('Lock was not synchronized')
          await new Promise(resolve => setTimeout(resolve, 50))
        }
        if (controller.signal.aborted || root.get('lockUntil') !== lease) throw new Error('Lock changed')
        await $fetch(`/api/rooms/${props.slug}/settle`, {
          method: 'POST', timeout: 20_000, body: {
            claims: Object.fromEntries(readLiveClaims(root.get('claims'), root.get('taps'))), splitUnclaimed,
            participants: Array.from(people, ([guestId, { nickname }]) => ({ guestId, nickname })),
          },
        })
        emit('reload')
      } catch (error) {
        if (controller.signal.aborted) return
        const code = (error as { statusCode?: number }).statusCode
        if (code && code < 500 && root.get('lockUntil') === lease) room.history.disable(() => root.set('lockUntil', 0))
        emit('reload')
        if (code === 409) confirmUnclaimed.value = true
        else settleError.value = code === 503 ? 'MYR conversion is unavailable. Try again shortly.' : 'Could not settle the bill. Try again.'
      } finally {
        settling.value = false
      }
    }
    toggle = itemId => {
      if (!canClaim.value || root.get('lockUntil') > Date.now()) return
      const taps = root.get('taps')
      const key = claimKey(itemId, guest.guestId)
      const claimed = taps.get(key) ?? root.get('claims').get(itemId)?.includes(guest.guestId) ?? false
      taps.set(key, !claimed)
    }
  }).catch(() => { if (!controller.signal.aborted) settleError.value = 'Could not load dish claims.' })
}, { immediate: true })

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
const yourShare = computed(() => shares.value.find(share => share.guestId === props.profile?.guestId)?.totalCents ?? 0)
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
    <p v-if="!connectionError && !spotty && profile && (!ready || !connected)" role="status" class="review-status mt-2">
      {{ ready ? 'Reconnecting to the room…' : 'Connecting to the room…' }}
    </p>
    <p v-else-if="locked || receipt.status === 'settled'" class="review-status mt-2">Claims are locked.</p>
    <p v-else-if="ready" class="review-status mt-2 text-sm">
      Tap a dish to claim or unclaim it. <Badge v-if="isHost" variant="outline">Host</Badge>
    </p>

    <ul class="mt-3 grid gap-2">
      <li v-for="item in dishes" :key="item.id" class="flex items-center gap-1 rounded-lg"
        :data-nudged="nudged.has(item.id) || undefined"
        :class="nudged.has(item.id) && 'bg-amber-100 ring-2 ring-amber-500 motion-safe:animate-pulse'">
        <button type="button"
          class="grid min-h-14 min-w-0 flex-1 gap-2 rounded-lg border bg-card p-3 text-left text-card-foreground enabled:hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 aria-pressed:border-primary aria-pressed:bg-primary/10"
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
        <Button v-if="isHost && !item.people.length" type="button" variant="ghost" size="icon" class="size-11 shrink-0"
          :aria-label="`Nudge ${item.name}`" :disabled="!connected || !canClaim"
          @click="emit('nudge', { type: 'NUDGE_ITEM', itemId: item.id, itemName: item.name })">
          <Bell aria-hidden="true" />
        </Button>
      </li>
    </ul>
  </section>

  <p v-if="settleError" class="review-warning mt-2" role="alert">{{ settleError }}</p>

  <div v-if="ready" class="sticky bottom-0 z-10 mt-5 flex flex-wrap items-center justify-between gap-2 rounded-t-lg border bg-background p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-md" role="status">
    <Button v-if="canUndo" type="button" variant="outline" size="sm" class="absolute right-3 bottom-full mb-2 rounded-full bg-background shadow-sm"
      :disabled="!canClaim" @click="undo">Undo Tap ↩️</Button>
    <strong class="tabular-nums">Your Share: {{ foreign ? formatter.format(yourShare / 100) : formatRinggit(yourShare) }}</strong>
    <Badge v-if="foreign && convertedShare !== undefined" variant="secondary">≈ {{ formatRinggit(convertedShare) }}</Badge>
    <span v-else-if="foreign && rateError" class="text-sm text-muted-foreground">MYR rate unavailable</span>
    <Button v-if="isHost" :disabled="!canSettle" @click="settle?.(false)">{{ settling ? 'Settling…' : 'Lock & Settle Bill' }}</Button>
  </div>
</template>
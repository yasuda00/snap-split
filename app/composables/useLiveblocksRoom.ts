import { createClient, LiveMap, type Room, type Status } from '@liveblocks/client'
import { toast } from 'vue-sonner'
import { guestPaymentToken } from '~/lib/split-guest'
import { liveRoomId, type GuestProfile } from '#shared/schemas/guest'

export type Presence = { nickname: string, color: string, activity: 'claiming' | 'viewing_qr' | 'paid' }
export type Participant = Pick<GuestProfile, 'nickname' | 'color'>
export type Storage = {
  claims: LiveMap<string, string[]>
  taps: LiveMap<string, boolean>
  participants: LiveMap<string, Participant>
  lockUntil: number
}
type UserMeta = { id: string, info: Participant & { isHost: boolean } }
export type TableEvent = { type: 'NUDGE_ITEM', itemId: string, itemName: string }
  | { type: 'FRIEND_PAID', nickname: string, amountCents: number }
  | { type: 'PAYMENT_STATUS_CHANGED' }
export type SplitRoom = Room<Presence, Storage, UserMeta, TableEvent>
const roomFullMessage = 'Table is full (10/10 active) — ask a friend who finished tapping to close their tab'

export function useLiveblocksRoom(options: {
  slug: string
  profile: Readonly<Ref<GuestProfile | undefined>>
  phase: Readonly<Ref<'open' | 'settled' | undefined>>
  activity: Readonly<Ref<Presence['activity']>>
  reload: () => Promise<'open' | 'settled' | undefined>
  onEvent: (event: TableEvent) => void
}) {
  const room = shallowRef<SplitRoom>()
  const status = ref<Status>('initial')
  const connectionError = ref('')
  const spotty = ref(false)
  const canUndo = ref(false)
  const checkingPhase = ref(false)
  const isHost = ref(false)
  const others = shallowRef<ReturnType<SplitRoom['getOthers']>>([])
  let dispose: (() => void) | undefined

  watch([options.profile, options.phase], ([guest, phase]) => {
    dispose?.()
    dispose = undefined
    if (!guest || !phase) return
    const paymentToken = guestPaymentToken(options.slug, guest.guestId, phase === 'open')
    if (!paymentToken) return

    const controller = new AbortController()
    const client = createClient<UserMeta>({
      // This endpoint needs the guest credentials as well as the Liveblocks room ID.
      authEndpoint: async () => {
        try {
          return await $fetch<{ token: string }>('/api/liveblocks-auth', {
            method: 'POST', body: { roomSlug: options.slug, ...guest, paymentToken, phase }, signal: controller.signal,
          })
        } catch (error) {
          if (!controller.signal.aborted && (error as { statusCode?: number }).statusCode === 409) options.reload()
          return { error: 'forbidden', reason: 'Could not authorize this room' }
        }
      },
      backgroundKeepAliveTimeout: 2 * 60 * 1000,
      preventUnsavedChanges: true,
      lostConnectionTimeout: 5000,
    })
    const { room: activeRoom, leave } = client.enterRoom<Presence, Storage, TableEvent>(liveRoomId(options.slug), {
      autoConnect: false,
      initialPresence: { nickname: guest.nickname, color: guest.color, activity: options.activity.value },
      initialStorage: phase === 'open'
        ? { claims: new LiveMap(), taps: new LiveMap(), participants: new LiveMap(), lockUntil: 0 }
        : {} as Storage, // Settled connections never load or initialize Storage.
    })
    let connectedBefore = false
    let editedOffline = false
    let statusRevision = 0
    const subscriptions = [
      activeRoom.subscribe('status', async next => {
        const revision = ++statusRevision
        status.value = next
        if (next !== 'connected') {
          if (connectedBefore && activeRoom.getStorageStatus() === 'synchronizing') editedOffline = true
          return
        }
        connectionError.value = ''
        if (connectedBefore || phase === 'settled') {
          checkingPhase.value = true
          editedOffline ||= activeRoom.getStorageStatus() === 'synchronizing'
          const confirmed = await options.reload()
          if (confirmed === 'settled' && phase === 'open' && editedOffline) {
            toast.warning('The bill was settled while you were away. Check your final share; offline taps may not have made it in.')
          }
          if (controller.signal.aborted || revision !== statusRevision) return
          if (!confirmed && phase === 'open') connectionError.value = 'Could not verify the bill. Retry before tapping.'
          editedOffline = false
          checkingPhase.value = false
        }
        connectedBefore = true
      }),
      activeRoom.subscribe('storage-status', next => {
        if (next === 'synchronizing' && activeRoom.getStatus() !== 'connected') editedOffline = true
      }),
      activeRoom.subscribe('lost-connection', event => { spotty.value = event === 'lost' }),
      activeRoom.subscribe('error', error => {
        spotty.value = false
        connectionError.value = error.context.code === 4005 ? roomFullMessage : 'Could not connect to the live room.'
        if (error.context.code === 4005) toast.error(roomFullMessage, { id: 'live-room-full' })
      }),
      activeRoom.subscribe('history', event => { canUndo.value = event.canUndo }),
      activeRoom.subscribe('others', next => { others.value = next }),
      activeRoom.subscribe('event', ({ event, user, connectionId }) => {
        if (event?.type === 'NUDGE_ITEM' && phase === 'open' && user?.info?.isHost === true) options.onEvent(event)
        if (phase === 'settled' && connectionId === -1 && (event?.type === 'FRIEND_PAID' || event?.type === 'PAYMENT_STATUS_CHANGED')) options.onEvent(event)
      }),
      activeRoom.events.self.subscribe(self => { isHost.value = self?.info?.isHost === true }),
    ]
    dispose = () => {
      controller.abort()
      subscriptions.forEach(unsubscribe => unsubscribe())
      leave()
      room.value = undefined
      status.value = 'initial'
      connectionError.value = ''
      spotty.value = canUndo.value = isHost.value = checkingPhase.value = false
      others.value = []
    }
    room.value = activeRoom
    activeRoom.connect()
  })
  watch(options.activity, activity => room.value?.updatePresence({ activity }))
  onUnmounted(() => dispose?.())

  function reconnect() {
    connectionError.value = ''
    room.value?.disconnect()
    room.value?.connect()
  }
  return { room, status, connectionError, spotty, canUndo, isHost, others, reconnect, checkingPhase }
}

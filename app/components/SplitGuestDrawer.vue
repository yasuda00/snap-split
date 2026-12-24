<script setup lang="ts">
import { Check } from '@lucide/vue'
import { Button } from '~/components/ui/button'
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from '~/components/ui/drawer'
import { Input } from '~/components/ui/input'
import { Label } from '~/components/ui/label'
import { avatarColors, type GuestProfile } from '#shared/schemas/guest'

const emit = defineEmits<{ join: [profile: GuestProfile] }>()
const nickname = ref('')
const color = ref<GuestProfile['color']>(avatarColors.Teal)

function join() {
  if (nickname.value.trim()) {
    emit('join', { guestId: crypto.randomUUID(), nickname: nickname.value.trim(), color: color.value })
  }
}
</script>

<template>
  <Drawer :open="true">
    <DrawerContent class="overflow-y-auto" @escape-key-down.prevent @interact-outside.prevent>
      <form class="mx-auto w-full max-w-sm pb-[max(1.5rem,env(safe-area-inset-bottom))]" @submit.prevent="join">
        <DrawerHeader>
          <DrawerTitle>Join the split</DrawerTitle>
          <DrawerDescription>Pick a name and color so everyone knows which dishes are yours.</DrawerDescription>
        </DrawerHeader>
        <div class="grid gap-4 px-4">
          <div class="grid gap-2">
            <Label for="split-nickname">Nickname</Label>
            <Input id="split-nickname" v-model="nickname" autocomplete="nickname" maxlength="32" required />
          </div>
          <fieldset>
            <legend class="mb-2 text-sm font-medium">Avatar color</legend>
            <div class="flex flex-wrap gap-2">
              <label v-for="(value, name) in avatarColors" :key="value" class="cursor-pointer">
                <input v-model="color" type="radio" name="avatar-color" :value="value" class="peer sr-only">
                <span class="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold text-white outline-offset-2 peer-focus-visible:outline-2 peer-focus-visible:outline-foreground" :style="{ backgroundColor: value }">
                  <Check class="size-3" :class="{ invisible: color !== value }" aria-hidden="true" />
                  {{ name }}
                </span>
              </label>
            </div>
          </fieldset>
          <Button type="submit" :disabled="!nickname.trim()">Join room</Button>
        </div>
      </form>
    </DrawerContent>
  </Drawer>
</template>

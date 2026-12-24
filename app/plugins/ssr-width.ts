import { provideSSRWidth } from '@vueuse/core'

// Some shadcn-vue components use useSSRWidth to avoid hydration errors on mobile.
export default defineNuxtPlugin((nuxtApp) => {
  provideSSRWidth(1024, nuxtApp.vueApp)
})

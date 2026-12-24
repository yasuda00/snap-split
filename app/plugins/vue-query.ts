import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'

// TanStack Query for Vue has no Nuxt module; wire it as a client plugin.
export default defineNuxtPlugin((nuxtApp) => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        // Cached FX rates and bill history: stay fresh for a minute, keep
        // unused cache for 30 minutes (swr-style background refresh).
        staleTime: 60 * 1000,
        gcTime: 30 * 60 * 1000,
      },
    },
  })
  nuxtApp.vueApp.use(VueQueryPlugin, { queryClient })
})

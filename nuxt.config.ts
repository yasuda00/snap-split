import tailwindcss from '@tailwindcss/vite'

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },

  $env: {
    slipTest: {
      buildDir: '.nuxt/slip-test',
      devtools: { enabled: false },
      routeRules: { '/split/e2e-makan': { redirect: '/split/e2emkn' } },
      serverHandlers: [{ route: '/api/e2e/reset-slip', method: 'post', handler: './tests/e2e/reset-slip.ts' }],
    },
  },

  modules: ['shadcn-nuxt', '@pinia/nuxt'],

  shadcn: {
    /** Prefix for all the imported components. */
    prefix: '',
    /** Directory that the component lives in. Will respect the Nuxt aliases. */
    componentDir: '@/components/ui',
  },

  runtimeConfig: {
    liveblocksSecretKey: '',
    geminiApiKey: '',
    geminiModel: 'gemini-3.6-flash',
    upstashRedisRestUrl: '',
    upstashRedisRestToken: '',
    receiptTrustProxy: false,
  },

  css: ['~/assets/css/tailwind.css'],

  vite: {
    plugins: [tailwindcss()],
  },
})

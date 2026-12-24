import { defineConfig } from '@playwright/test'

const port = 3197
const baseURL = `http://127.0.0.1:${port}`
export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.e2e.ts',
  workers: 1,
  use: { baseURL },
  webServer: {
    command: `node --import ./tests/e2e/provider-fixture.mjs ./node_modules/nuxt/bin/nuxt.mjs dev --host 127.0.0.1 --port ${port} --strictPort --no-takeover --no-fork --no-tui --dotenv .env.example --envName slipTest`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      NUXT_IGNORE_LOCK: '1',
      DATABASE_URL: 'postgresql://fixture:fixture@neon.fixture.invalid/neondb',
      NUXT_LIVEBLOCKS_SECRET_KEY: 'sk_fixture',
      NUXT_GEMINI_API_KEY: 'fixture',
      NUXT_GEMINI_MODEL: 'gemini-fixture',
      NUXT_UPSTASH_REDIS_REST_URL: 'https://redis.fixture.invalid',
      NUXT_UPSTASH_REDIS_REST_TOKEN: 'fixture',
      GOOGLE_GENAI_USE_VERTEXAI: 'false',
    },
  },
})

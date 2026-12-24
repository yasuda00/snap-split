# Nuxt Minimal Starter

Look at the [Nuxt documentation](https://nuxt.com/docs/getting-started/introduction) to learn more.

## Setup

Make sure to install dependencies:

```bash
# npm
npm install

# pnpm
pnpm install

# yarn
yarn install

# bun
bun install
```

## Development Server

Start the development server on `http://localhost:3000`:

```bash
# npm
npm run dev

# pnpm
pnpm dev

# yarn
yarn dev

# bun
bun run dev
```

## Receipt scanning

The Pelita Nasi Kandar sample works without credentials. For photo scanning, set `NUXT_GEMINI_API_KEY`, `NUXT_UPSTASH_REDIS_REST_URL`, and `NUXT_UPSTASH_REDIS_REST_TOKEN` (see `.env.example`). The app sends the compressed photo to Gemini for transcription; it does not save the image. The parsed draft stays in browser memory until reload.

`POST /api/receipt/parse` accepts multipart field `image` or JSON `{ "imageBase64": "…", "mimeType": "image/jpeg" }` (plain base64, JPEG/PNG/WebP, up to 5 MiB). It returns `{ receipt, checksumMatch }`. Scan requests use an Upstash sliding window of five per IP per hour; HTTP 429 includes `data.code: RECEIPT_RATE_LIMITED` and a `Retry-After` header. Only enable `NUXT_RECEIPT_TRUST_PROXY` if your ingress replaces `X-Forwarded-For` with the actual client IP and cannot be bypassed; otherwise the app uses the socket address.

## Host review and rooms

Edit the receipt at `/review` and create a split room. Prices are line totals, not unit prices; changing currency does not convert the amounts. The server recalculates the room total and distributes each line total over its individual items. An optional DuitNow QR image is compressed in the browser and stored with the room. The split link opens a live room. Diners pick a nickname and avatar color once per browser, then tap dishes to claim or unclaim them. Shares update as others tap. For foreign receipts, the original-currency share stays visible alongside its estimated MYR equivalent from Frankfurter. The host can lock and settle the bill, choosing whether to split unclaimed items among everyone who joined. Settled links read directly from Postgres, without joining Liveblocks. Diners can review their itemized share, pay using the host’s DuitNow QR if supplied, and mark themselves paid from the browser they joined with. Paid status is self-reported—not bank confirmation. The WhatsApp button shares the names, amounts, paid statuses, and room link. Foreign-currency bills save the MYR conversion at settlement.

Set `NUXT_LIVEBLOCKS_SECRET_KEY` in `.env` to enable live rooms. To verify multiplayer, create a MYR room with a RM 12.00 dish and no adjustments. Open its link in the host browser and a separate private browser context. Join with different nicknames, then claim the dish from each browser in turn. Both should show both avatar pills, zero unclaimed items, and `Your Share: RM 6.00` without a reload. Only the browser that created the room should show the Host badge.

Set `DATABASE_URL` in `.env` for room creation. Use `npm run db:check` to verify connectivity, `npx drizzle-kit generate` to generate migration SQL, and `node --env-file=.env node_modules/drizzle-kit/bin.cjs push --verbose` to sync an approved Neon database. `push` does not record migrations; do not run the initial generated migration on a database already initialized with `push`.

## Production

Build the application for production:

```bash
# npm
npm run build

# pnpm
pnpm build

# yarn
yarn build

# bun
bun run build
```

Locally preview production build:

```bash
# npm
npm run preview

# pnpm
pnpm preview

# yarn
yarn preview

# bun
bun run preview
```

Check out the [deployment documentation](https://nuxt.com/docs/getting-started/deployment) for more information.

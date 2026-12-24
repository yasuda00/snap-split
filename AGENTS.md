# AGENTS.md — snap-split

Guidelines for AI coding agents working in this repository.

## Project

**snap-split** — https://github.com/yasuda00/snap-split, branch `main`.
Nuxt 4 (`nuxt ^4.7.1`, Vue 3.5) + TypeScript, npm. Verify with
`npm run build`; typecheck with `npx nuxt typecheck`.
Run the receipt schema, integer-sen split, and mocked receipt API tests with `npm test`.
Flow 1 scans receipt photos with Gemini Flash; it
hands off an in-memory Pinia draft to `/review`. Receipt and transfer-slip
uploads support iPhone HEIC/HEIF by converting in the browser before upload.
The sample needs no providers.
The shared modules are in `shared/schemas/receipt.ts` and `shared/utils/split-math.ts`.
Stack: Tailwind CSS v4 (`@tailwindcss/vite`) + shadcn-vue (reka-ui,
`shadcn-nuxt` module, components in `app/components/ui`); Pinia
(`@pinia/nuxt`) for client state; TanStack Query
(`app/plugins/vue-query.ts` — client plugin, no Nuxt module exists);
Zod for schema validation; Drizzle ORM over `drizzle-orm/neon-http`.
Database: Neon Postgres project **snapandsplit** (`super-thunder-00297966`,
region `aws-ap-southeast-1`), connected via `DATABASE_URL` in `.env`
(gitignored; copy shape from `.env.example`). Server-side access through
`server/db/index.ts` (exports `getDb()` via `neon-http`). Flow 2 reviews
and edits receipt drafts, then creates a room and its expanded items in an
atomic batch. Flows 3–4 load the receipt in `/split/[slug]` and use
Liveblocks Storage for shared claims; set `NUXT_LIVEBLOCKS_SECRET_KEY`
server-side. Guest profiles stay in browser storage and the host role comes
from the room's creation cookie. Flow 5 saves the server-calculated split in
Postgres; settled links load without Liveblocks, and returning participants
can connect for payment presence and celebrations without writing Storage.
Settlement shows the host’s uploaded DuitNow QR and lets guests copy their share amount. Manual payment status writes
are removed, and legacy self-reports are not verified. Returning guests can
upload a transfer receipt for their own share. Gemini checks the screenshot,
not the bank ledger; the app does not save the image. Run `npm run test:e2e`
for the receipt flow with mocked providers and disposable Postgres.
Apply `0003_verified_settlement.sql` after `0002` before deploying the receipt verification changes.
Apply `0002_liveblocks_claim_backup.sql` before deploying this build, even
if backups are disabled: room creation uses the updated schema. Enable idle
claim backups by registering `/api/webhooks/liveblocks` for `storageUpdated`
and `userLeft` and setting `LIVEBLOCKS_WEBHOOK_SECRET`.
Deploy the per-guest claim format between active tables: everyone at an open
table must reload before tapping or settling. Older tabs cannot read new taps.
The saved settlement is authoritative: outstanding open-room tokens are not
revoked by settlement and queued offline taps may miss the final snapshot.
Room links can be shared by table QR, native share or clipboard, and WhatsApp;
server-rendered OpenGraph tags summarize the receipt for chat previews.
The schema is in `server/db/schema.ts`, with generated SQL in
`drizzle/`. `npm run db:check` verifies connectivity; `/api/health` is the
live smoke route.
Do not invent a tech stack or feature list; update this section as features land.

## MCP servers for this project

Five MCP servers are configured and connected:

### context7 (HTTP) — up-to-date library docs

Use for any library, framework, SDK, or CLI question instead of guessing
from memory. Tools: `resolve_library_id` → `query_docs` (main workflow),
plus `read_resource` / `list_resources` / `list_prompts` / `get_prompt`.
Resolve the library ID first, then query; docs are version-accurate.

### shadcn-vue (stdio) — component registry access

Tools (9): search/view/list items in registries, get add commands, get
usage examples, audit checklist, project registries.

- Registry arguments are **@namespaces** (e.g. `@shadcn`), not bare names —
  `"shadcn-vue"` is rejected as an invalid namespace.
- Project-scoped tools (`get_project_registries`, listing, add commands)
  use the existing root `components.json`.
- After generating new components/code, run the audit-checklist tool.

When adding UI components, prefer these registry tools (search → view →
add command) over hand-writing components or copying from random web
sources.

### liveblocks (HTTP) — collaborative rooms/threads/storage inspection

Hosted at `https://mcp.liveblocks.io/mcp`, OAuth-signed-in, read-mostly.
Tools (15): get rooms, room, threads, thread (with participants and
subscriptions), comments, inbox notifications, notification settings,
active users, storage documents, Yjs documents.

- Use to inspect live collaboration state (rooms, threads, comments)
  instead of guessing from the REST API.
- Read-only tools; app code still uses the Liveblocks SDK with project
  keys from the dashboard (never committed).

### upstash (HTTP) — Upstash resources (Redis, QStash, Vector, Search, Blob)

Hosted at `https://mcp.upstash.com/mcp`, OAuth-signed-in. Tools (82)
covering Redis (list/create/manage databases, run commands, insights),
QStash (schedules, publishing, DLQ), Vector, Search, Blob buckets, Box,
and resource listing.

- `mcp__upstash__list_resources` lists what exists in the account.
- Also serves Upstash SDK skills via `skill://upstash/...` resources —
  read them before writing Redis/QStash/Vector/Search/Blob code instead
  of guessing the SDK API.

### neon (hosted connector) — Neon Postgres projects/branches/databases

Connected via the hosted `neon_mcp` connector (OAuth). Tools cover
listing projects, branches, and databases per branch, plus project/branch
management. `branch_id` args are ids (`br-...`), not names — resolve with
`list_branches` first.

- The app's Neon project is **snapandsplit** (id `super-thunder-00297966`,
  Postgres 18, region `aws-ap-southeast-1`), same org as `cms-app`.
- Connection strings come from the Neon console — never commit them.

## Environment

- Windows 11 + Git Bash (MSYS). Native programs (git, node, npm, npx) do
  not get MSYS path translation: pass `C:/Users/<user>/...`-style
  forward-slash paths, never `/c/...` or bare `/tmp`.
- PostgreSQL 17 CLI tools live in `C:/Program Files/PostgreSQL/17/bin`
  (not on PATH) if needed.

## Keeping this file honest

Update when the project overview changes or a repeated pitfall shows up.

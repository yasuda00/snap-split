# AGENTS.md — snap-split

Guidelines for AI coding agents working in this repository.

## Project

**snap-split** — https://github.com/yasuda00/snap-split, branch `main`.
Nuxt 4 (`nuxt ^4.7.1`, Vue 3.5) scaffold, npm. Verify with `npm run build`.
Do not invent a tech stack or feature list; update this section as features land.

## MCP servers for this project

Two MCP servers are configured and connected:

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
  require a `components.json` in the repo. This repo has none yet; when
  the frontend is created, run `npx shadcn-vue@latest init` first.
- After generating new components/code, run the audit-checklist tool.

When adding UI components, prefer these registry tools (search → view →
add command) over hand-writing components or copying from random web
sources.

## Environment

- Windows 11 + Git Bash (MSYS). Native programs (git, node, npm, npx) do
  not get MSYS path translation: pass `C:/Users/<user>/...`-style
  forward-slash paths, never `/c/...` or bare `/tmp`.
- PostgreSQL 17 CLI tools live in `C:/Program Files/PostgreSQL/17/bin`
  (not on PATH) if needed.

## Keeping this file honest

Update when the project overview changes or a repeated pitfall shows up.

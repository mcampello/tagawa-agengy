# Tagawa Mídia v1.0

Multi-client paid media analytics web app for Meta / Google / TikTok Ads, built for the Tagawa agency (São Paulo). Analysts upload weekly CSV exports; the app parses, normalizes, computes WoW deltas, fires deterministic alerts, and offers Anthropic-powered insights. Portuguese-Brazilian only.

## Architecture

- **Monorepo** (pnpm workspace) with two services:
  - `artifacts/api-server` — Express + Drizzle (PostgreSQL) + Replit Auth + Anthropic proxy
  - `artifacts/web` — React + Vite + Tailwind + shadcn/ui + Recharts
- Shared libraries:
  - `lib/api-spec` — single OpenAPI spec; orval generates the typed React-Query client (`lib/api-client-react`) and zod schemas (`lib/api-zod`) for the backend.
  - `lib/db` — Drizzle schema + neon-serverless client.
  - `lib/csv-parser` — Platform fingerprinting, Google preamble stripping, BR number/date parsing, ISO-week mapping, **platform-native campaign ID extraction**.
  - `lib/replit-auth-web` — `useAuth()` hook for the SPA.
  - `lib/integrations-anthropic-ai` — Replit AI proxy → Anthropic (Sonnet 4.5).

## Domain model (Drizzle, all under `lib/db/src/schema/tagawa.ts`)
clients → (objectives, vehicles, products, campaigns) ; products → (campaigns, weeks, imports) ; campaigns → (clientId, productId, objective, vehicle, platformCampaignId, isArchived) ; records → (week, campaign?) ; alerts.

The `campaigns` table is uniquely indexed on `(clientId, platform, platformCampaignId)` — the native ID lives at the *client* level so the same product can be re-pointed under another campaign without losing its imports. Campaigns are soft-archived via `isArchived` (PATCH `/campaigns/:id { isArchived: true }`); imports.preview ignores archived rows when matching CSV IDs. Records `campaignId` is `ON DELETE SET NULL` so historical imports survive campaign edits.

## Hierarchy & taxonomy
**Cliente → Produto → Objetivo → Veículo → Campanha** is the explicit, manually-curated structure. There is **no tag inference**. **Objetivos and Veículos are GLOBAL per user account** (FK `user_id`, unique `(user_id, name)`) — every client of the same user shares the same lists. They are managed from any client's `/clientes/:id/configuracoes` page (changes appear under all clients). Lists start empty (no defaults seeded). Every campaign carries `platformCampaignId` (the native Meta/Google/TikTok ID) so CSV rows are matched 1:1 by ID rather than by fuzzy name parsing.

## Backend
- Replit Auth-protected REST under `/api/*` (cookieParser + authMiddleware + CORS credentials).
- Routes: clients, products, **objectives** (per-USER CRUD, no clientId; 409 on delete-in-use), **vehicles** (idem), campaigns (require objectiveId + vehicleId + platformCampaignId), weeks (with status updates), imports (transactional preview + confirm with overwrite + per-binding existing-campaign-or-new-campaign resolution; matches incoming rows by platformCampaignId), performance (KPIs with WoW skipping `sem_veiculacao`, platform breakdown, timeseries, campaign rows joined with objective + vehicle names), alerts (GET/POST = replace), insights (auto + chat with 10/hr per-user rate limit), overview.
- Insights call `claude-sonnet-4-5` with a sóbrio pt-BR system prompt; auto returns parsed JSON insights, chat returns plain text.

## Frontend
- Routes: `/login`, `/` (overview), `/clientes`, `/clientes/:id/produtos`, **`/clientes/:id/configuracoes`** (objectives + vehicles CRUD), `/clientes/:id/importar` (3-step wizard), `/produtos/:id` (dashboard), `/produtos/:id/semanas`, `/produtos/:id/campanhas`.
- Sidebar tree: Cliente → (Objetivos & Veículos link) → Produto → (last weeks + Hierarquia branch with Objetivo → Veículo → Campanha).
- 3-step CSV import: upload → review (auto-linked rows by platformCampaignId vs. manual binding pickers for product+objective+vehicle+name) → confirm; 409 conflict triggers an overwrite confirmation step.
- Client-side deterministic alerts in `src/lib/alerts.ts`, persisted via `usePersistAlerts`.

## Tagawa Design System (LOCKED)
- Palette: sumi-red `#B4161B`, washi cream `#F4EBDD`, ink `#1A1512` (with tokenized variants in `artifacts/web/src/styles/colors_and_type.css`). Platform native colors (#0866FF / #4285F4 / #EE1D52) only inside platform pill badges.
- Type: Cormorant Garamond serif for headings, Inter sans for body, Noto Serif JP for accents.
- Small radii (2/4/6/10 px), soft ink-tinted shadows. **No emojis. No gradients. No alternative palette.**

## Key conventions
- All pt-BR copy. `Intl.NumberFormat('pt-BR', ...)` for currency / percentages. ISO weeks. Dates dd/mm/yyyy.
- Backend cast: `String(req.params.id)` because Express types widen to `string | string[]`.
- `lib/api-zod/src/index.ts` re-exports zod schemas via `export *` and explicitly aliases generated types to avoid name collisions.
- CSS `@import url(...)` for Google Fonts must be at the top of `index.css` (CSS-spec ordering).
- Vite dev server reads `PORT` from env. Web artifact runs on local port 22333.
- Post-merge: `scripts/post-merge.sh` runs `pnpm install`, then `scripts/wipe-and-seed.mjs` (idempotent migration that converts legacy per-client objectives/vehicles to per-user, deduplicates by `(user_id, lower(trim(name)))`, repoints `campaigns.objective_id`/`vehicle_id` to surviving rows, drops legacy `client_id` columns/indexes, adds the new FK + unique index), then `pnpm --filter db push`. **No defaults are seeded** — accounts start with empty objective/vehicle lists.

## Workflows
- `artifacts/api-server: API Server` — `pnpm --filter @workspace/api-server run dev` (port 8080).
- `artifacts/web: web` — `pnpm --filter @workspace/web run dev` (port 22333).
- `artifacts/mockup-sandbox: Component Preview Server` — vite dev (port 8081).

## Environment
- `DATABASE_URL` provisioned (PostgreSQL).
- Replit Auth and Anthropic templated via `lib/integrations`.
- `META_SYSTEM_USER_TOKEN` — Meta Marketing API system-user access token. Set to `mock` to enable deterministic mock-mode (returns synthesized campaigns/insights for the requested ISO week, useful for dev/CI without hitting Meta).

## Meta direct ingestion (no CSV)
- Adapter pattern under `artifacts/api-server/src/lib/ingestion/` (`IngestionAdapter` interface in `types.ts`, Meta impl in `meta-adapter.ts` with pagination + 429/5xx retry + `TokenInvalidError`). Objective normalization lives in `objective-mapping.ts` (Meta `OUTCOME_*` / legacy values → user objective by name match).
- Schema additions on `clients`: `meta_ad_account_id` (`act_…`), `meta_auto_sync_enabled`, and per-client schedule overrides `sync_override_day_of_week|hour|minute|window`. New table `sync_settings` (account-wide defaults: `auto_sync_enabled`, `auto_sync_day_of_week` 0–6, `auto_sync_hour` 0–23, `auto_sync_minute` 0–59, `auto_sync_window` enum `previous_week|last_two_weeks|current_week`, `last_run_at`, `next_run_at`, `token_status` enum `unknown|ok|expiring_soon|invalid`, `token_status_checked_at`, `token_status_message`). New table `sync_runs` (history; status enum `running|success|partial|failed|skipped`, year/isoWeek, source `manual|auto|backfill`, summary jsonb, errorMessage). Migration generated to `lib/db/drizzle/0000_*.sql`; apply with `pnpm --filter @workspace/db push` for dev or replay the SQL in prod.
- Routes (mounted under `/api`): `POST /imports/from-source/preview` (validates `productId` ownership when supplied, fetches via adapter, computes diff vs **latest prior import** for the same client/platform — joined through `productsTable.clientId` for tenant scoping — returns `{ newCampaigns, updatedCampaigns, missingCampaigns, totals, baselineYear, baselineIsoWeek }`. `dryRun=false` triggers `persistAutoConfirm`). `GET|PUT /settings/sync`. `POST /clients/:id/meta/test` (token + ad-account access check). `GET /sync-runs` and `GET /sync-runs/:id`. Per-client overrides are managed via the existing `PATCH /clients/:id` (accepts `metaAutoSyncEnabled` + `syncOverride*` fields).
- Scheduler `lib/sync/scheduler.ts` started from `api-server/src/index.ts`: 1-min tick iterates each user's eligible clients (auto-sync on + ad-account set), computes per-client `nextRunAt` via `computeNextRunAtForClient` (override fallback to user defaults), runs the per-client `effectiveWindowForClient` lookback. Persistence uses the shared `persistAutoConfirm` helper — **auto-confirms only campaigns whose `(productId, objectiveId, vehicleId)` are already known**; the auto path marks affected weeks as `importada` (the manual /sync preview's confirm path leaves them `pendente` for explicit publishing). Unmapped → run `status=partial`, surfaced in /sync UI for manual binding via existing import wizard. On failure the scheduler inserts `alerts` rows of kind `auto_sync_failed` (level `critical`) for every product on the client so failures show on the home/overview. 30-min tick performs token health check and marks settings `tokenStatus=invalid` on `TokenInvalidError`.
- Frontend: nav entry **Sincronização** (RefreshCw). Routes `/sync` (manual preview + diff panel with `Descartar` / `Sincronizar agora (campanhas mapeadas)` / link to wizard for unmapped weeks; baseline week shown in footer), `/sync/historico` (runs table with `Ver detalhes` dialog and `Reabrir no assistente` link), `/sync/configuracoes` (day-of-week + hour + minute + window). `MetaConnectionCard` on `/clientes/:id/configuracoes` for ad-account ID + Test connection. `DashboardShell` shows a top banner whenever `tokenStatus` is `invalid` or `expiring_soon`, linking to `/sync/configuracoes`.
- Env: `META_SYSTEM_USER_TOKEN` (long-lived system-user token). Set to `mock` to exercise the entire flow against a deterministic in-memory dataset (used for development and tests).
- Pragmatic deviation: `/sync` links into the existing 3-step wizard at `/clientes/:id/importar?platform=meta&year=Y&isoWeek=W` for fully-manual mapping; the wizard was not refactored to consume `from-source` directly. Per-client overrides reuse `PATCH /clients/:id` rather than a dedicated `/clients/:id/sync-overrides` endpoint.

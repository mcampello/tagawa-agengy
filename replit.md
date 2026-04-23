# Tagawa Performance v1.0

Multi-client paid media analytics web app for Meta / Google / TikTok Ads, built for the Tagawa agency (São Paulo). Analysts upload weekly CSV exports; the app parses, normalizes, tags, computes WoW deltas, fires deterministic alerts, and offers Anthropic-powered insights. Portuguese-Brazilian only.

## Architecture

- **Monorepo** (pnpm workspace) with two services:
  - `artifacts/api-server` — Express + Drizzle (PostgreSQL) + Replit Auth + Anthropic proxy
  - `artifacts/web` — React + Vite + Tailwind + shadcn/ui + Recharts
- Shared libraries:
  - `lib/api-spec` — single OpenAPI spec; orval generates the typed React-Query client (`lib/api-client-react`) and zod schemas (`lib/api-zod`) for the backend.
  - `lib/db` — Drizzle schema + neon-serverless client.
  - `lib/csv-parser` — Platform fingerprinting, Google preamble stripping, BR number/date parsing, ISO-week mapping, campaign-name token tagger.
  - `lib/replit-auth-web` — `useAuth()` hook for the SPA.
  - `lib/integrations-anthropic-ai` — Replit AI proxy → Anthropic (Sonnet 4.5).

## Domain model (Drizzle, all under `lib/db/src/schema/tagawa.ts`)
clients → products → (campaigns, weeks, imports) → records ; campaign_mappings ; tags / campaign_tags ; alerts.

## Backend
- Replit Auth-protected REST under `/api/*` (cookieParser + authMiddleware + CORS credentials).
- Routes: clients, products, campaigns, weeks (with status updates), imports (transactional with overwrite + bindings + mapping memory), performance (KPIs with WoW skipping `sem_veiculacao`, platform breakdown, timeseries, campaign rows with tags), alerts (GET/POST = replace), insights (auto + chat with 10/hr per-user rate limit), overview.
- Insights call `claude-sonnet-4-5` with a sóbrio pt-BR system prompt; auto returns parsed JSON insights, chat returns plain text.

## Frontend
- Routes: `/login`, `/` (overview), `/clientes`, `/clientes/:clientId/produtos`, `/produtos/:productId` (dashboard), `/produtos/:productId/importar` (3-step wizard), `/produtos/:productId/semanas`.
- Client-side deterministic alerts in `src/lib/alerts.ts`, persisted via `usePersistAlerts`.
- 3-step CSV import: parse with `@workspace/csv-parser` → confirm metadata + bind campaigns → submit; 409 conflict triggers an overwrite confirmation dialog.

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

## Workflows
- `artifacts/api-server: API Server` — `pnpm --filter @workspace/api-server run dev` (port 8080).
- `artifacts/web: web` — `pnpm --filter @workspace/web run dev` (port 22333).
- `artifacts/mockup-sandbox: Component Preview Server` — vite dev (port 8081).

## Environment
- `DATABASE_URL` provisioned (PostgreSQL).
- Replit Auth and Anthropic templated via `lib/integrations`.

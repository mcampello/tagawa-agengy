# `@workspace/e2e-tests`

End-to-end Playwright tests that drive the running web app + API server.

## Run

```sh
# Make sure the dev workflows are up:
#   - artifacts/web (web)             on $PORT (default 22333)
#   - artifacts/api-server (API)      on 8080
# DATABASE_URL and AUTH_USER must be set (already are in this Repl).

pnpm --filter @workspace/e2e-tests install
pnpm --filter @workspace/e2e-tests exec playwright install --with-deps chromium
pnpm --filter @workspace/e2e-tests test
```

Configurable env vars:

| var               | default                       | purpose                       |
| ----------------- | ----------------------------- | ----------------------------- |
| `E2E_BASE_URL`    | `http://localhost:22333`      | Web preview origin            |
| `E2E_API_BASE`    | `http://localhost:8080`       | API server origin (login)     |
| `DATABASE_URL`    | (required)                    | Direct DB access for fixtures |
| `AUTH_USER`       | `user@tagawa.com.br`          | Dev-login user id             |

## Tests

### `wow-skip-unpublished.spec.ts`

Proves that the Week-over-Week comparison on the product dashboard
(`/produtos/:productId`) skips weeks with status `pendente` /
`sem_veiculacao`. Drives the real public surface end-to-end:

1. Creates an isolated client / product / objective / vehicle through
   the public REST endpoints (`POST /api/clients`, `/api/products`, …).
2. Imports a Google Ads CSV for week N (cost = 1000) and week N+2
   (cost = 3000) via `/api/imports/preview` + `/api/imports/confirm`.
   The import endpoint auto-backfills the intermediate week N+1 as
   `pendente`. Asserts the "Investimento" card variation is `200,0%`
   on week N+2 (proving N+1 was skipped).
3. Imports another CSV for week N+1 (cost = 2000) — flipping it from
   `pendente` to `importada` — and re-asserts the variation drops to
   `50,0%`.
4. Reverts N and N+1 to `pendente` via `PATCH /api/weeks/:id` (the
   supported status-change endpoint) and re-asserts the variation
   shows the `—` placeholder (no `NaN`, no `0%`).

Coverage scope: the only screen that surfaces WoW deltas is the
product dashboard. The client overview (`/`) shows status badges and
alert counts but no variation, so it is intentionally out of scope.

All entities are tagged with a random `nanoid` suffix and removed via
`afterAll` cleanup so the dev database stays tidy.

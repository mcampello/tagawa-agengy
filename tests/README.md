# Tests

End-to-end fixtures and tests for the Tagawa Mídia artifact.

## Layout

```
tests/
  fixtures/                       # Tiny CSVs (<10 lines) safe to commit
    google-week-n.csv             # Google Ads, ISO week 13/2026
    google-week-n-plus-1.csv      # Google Ads, ISO week 14/2026 (same product)
    meta-week-n.csv               # Meta Ads,   ISO week 13/2026 (different platform)
  e2e/                            # @workspace/e2e-tests Playwright package
    tests/
      import-flow.spec.ts         # AGE-39 — Playwright UI E2E (4 scenarios)
      wow-skip-unpublished.spec.ts
      helpers/                    # shared API/auth/db helpers
    playwright.config.ts
    tsconfig.json
    package.json
```

The Node-based API driver lives at `scripts/e2e-import-flow.mjs`.

## Running

A single command runs everything:

```sh
pnpm test:e2e
```

Which runs, in order:

1. `@workspace/csv-parser` Vitest unit tests
2. `node scripts/e2e-import-flow.mjs` — API driver covering all four scenarios
3. `pnpm --filter @workspace/e2e-tests test` — full Playwright suite,
   including `import-flow.spec.ts` (the real UI E2E for AGE-39)

## Prerequisites for the Playwright stage

The UI test logs in via the real `/login` page, so the dev server must be
running and these env vars must be set:

- `AUTH_USER`, `AUTH_PASSWORD` — credentials of an existing admin user
- `REPLIT_DEV_DOMAIN` (set automatically on Replit) — used as `baseURL`

## Scenarios covered by `import-flow.spec.ts`

1. **Clean import** — Google Ads CSV for ISO week 13/2026 produces 2 new
   campaigns, week marked `importada`, dashboard shows the campaigns
   tagged with the chosen Produto/Objetivo/Veículo.
2. **Overwrite conflict** — Re-uploading the same CSV surfaces the
   "Sobrescrever" confirmation dialog; after confirming, no duplicate
   campaigns or imports are created.
3. **Different week coexists** — Google Ads CSV for week 14/2026 is
   imported alongside week 13; campaigns are reused via
   `platformCampaignId` (still 2 campaigns, not 4).
4. **Different platform coexists** — Meta Ads CSV for week 13 is imported
   alongside the Google data; final dashboard state is 2 google + 2 meta
   campaigns, all correctly tagged.

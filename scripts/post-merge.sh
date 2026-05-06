#!/bin/bash
set -e
pnpm install --frozen-lockfile
node scripts/wipe-and-seed.mjs
pnpm --filter db push

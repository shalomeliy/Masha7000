#!/bin/bash
# Stage 3, step 6b. Run in Cloud Shell from the repo folder, after the first deploy:
#   bash deploy/cloudrun/env.sh
# Copies the app's settings from Vercel (production) to the Cloud Run service. Secrets go to Secret Manager,
# stored only in Tel Aviv, and are never printed. A secret Vercel will not give back ("Sensitive") is asked
# for with a hidden prompt: paste it there, it does not show on the screen.
set -euo pipefail
gcloud config set project masha7000 >/dev/null 2>&1
cd "$(dirname "$0")"
TMP=$(mktemp -d)
trap 'shred -u "$TMP"/* 2>/dev/null; rm -rf "$TMP"' EXIT
npx -y vercel@latest login
npx -y vercel@latest link --yes --project masha7000 --scope delvr --cwd "$TMP" >/dev/null
npx -y vercel@latest env pull "$TMP/vercel.env" --environment=production --yes --cwd "$TMP" >/dev/null
node env.mjs "$TMP/vercel.env"

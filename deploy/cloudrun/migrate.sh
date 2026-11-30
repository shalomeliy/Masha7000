#!/bin/bash
# Stage 3, step 9. Run in Cloud Shell from the repo folder, after env.sh:
#   bash deploy/cloudrun/migrate.sh --dry-run    (only counts, writes nothing)
#   bash deploy/cloudrun/migrate.sh              (copies the live store -> Firestore; the live store is only read)
# Runs inside Google (a Cloud Run Job with the app's own image), so the Upstash keys stay in Secret Manager.
set -euo pipefail
gcloud config set project masha7000 >/dev/null 2>&1
R=me-west1
RUN_SA=masha7000-run@masha7000.iam.gserviceaccount.com
MODE=${1:-}
# The live store: Vercel's Redis (SOURCE_REDIS_URL, saved with secret.sh) or Upstash REST (UPSTASH_URL + UPSTASH_TOKEN).
if gcloud secrets describe SOURCE_REDIS_URL >/dev/null 2>&1; then
  SRC=SOURCE_REDIS_URL=SOURCE_REDIS_URL:latest
else
  SRC=UPSTASH_URL=UPSTASH_URL:latest,UPSTASH_TOKEN=UPSTASH_TOKEN:latest
fi
IMAGE=$(gcloud run services describe masha7000 --region $R --format='value(spec.template.spec.containers[0].image)')
ARGS=build/server/server/migrateKv.js
[ "$MODE" = "--dry-run" ] && ARGS="$ARGS,--dry-run"
gcloud run jobs deploy migrate-kv --image "$IMAGE" --region $R --service-account $RUN_SA \
  --command node --args="$ARGS" --set-env-vars KV_BACKEND=firestore \
  --set-secrets $SRC,SESSION_KEY=SESSION_KEY:latest \
  --max-retries 0 --task-timeout 1800 --quiet >/dev/null
gcloud run jobs execute migrate-kv --region $R --wait --quiet >/dev/null || echo "THE JOB FAILED (the lines below say why)"
sleep 15
gcloud logging read 'resource.type="cloud_run_job" AND resource.labels.job_name="migrate-kv"' \
  --freshness=15m --order=asc --format='value(textPayload)' | grep -v '^$' | tail -40

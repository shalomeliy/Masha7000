#!/bin/bash
# Stage 3, step 9. Run in Cloud Shell from the repo folder, after env.sh:
#   bash deploy/cloudrun/migrate.sh --dry-run    (only counts, writes nothing)
#   bash deploy/cloudrun/migrate.sh              (copies Upstash -> Firestore; Upstash is only read)
# Runs inside Google (a Cloud Run Job with the app's own image), so the Upstash keys stay in Secret Manager.
set -euo pipefail
R=me-west1
RUN_SA=masha7000-run@masha7000.iam.gserviceaccount.com
MODE=${1:-}
IMAGE=$(gcloud run services describe masha7000 --region $R --format='value(spec.template.spec.containers[0].image)')
ARGS=build/server/server/migrateKv.js
[ "$MODE" = "--dry-run" ] && ARGS="$ARGS,--dry-run"
gcloud run jobs deploy migrate-kv --image "$IMAGE" --region $R --service-account $RUN_SA \
  --command node --args="$ARGS" --set-env-vars KV_BACKEND=firestore \
  --set-secrets UPSTASH_URL=UPSTASH_URL:latest,UPSTASH_TOKEN=UPSTASH_TOKEN:latest,SESSION_KEY=SESSION_KEY:latest \
  --max-retries 0 --task-timeout 1800 --quiet >/dev/null
gcloud run jobs execute migrate-kv --region $R --wait --quiet >/dev/null || echo "THE JOB FAILED (the lines below say why)"
sleep 15
gcloud logging read 'resource.type="cloud_run_job" AND resource.labels.job_name="migrate-kv"' \
  --freshness=15m --order=asc --format='value(textPayload)' | grep -v '^$' | tail -40

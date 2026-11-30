#!/bin/bash
# Puts one secret into Secret Manager (stored only in Tel Aviv) with a hidden prompt; the server's account may read it.
#   bash deploy/cloudrun/secret.sh SOURCE_REDIS_URL
set -euo pipefail
NAME=${1:?name}
P=masha7000
RUN_SA=masha7000-run@$P.iam.gserviceaccount.com
read -s -r -p "Paste $NAME and press Enter (it will not show): " V; echo
[ -n "$V" ] || { echo "nothing pasted"; exit 1; }
gcloud secrets describe "$NAME" --project $P >/dev/null 2>&1 || \
  gcloud secrets create "$NAME" --project $P --replication-policy=user-managed --locations=me-west1 --quiet >/dev/null
printf '%s' "$V" | gcloud secrets versions add "$NAME" --project $P --data-file=- --quiet >/dev/null
gcloud secrets add-iam-policy-binding "$NAME" --project $P --member "serviceAccount:$RUN_SA" --role roles/secretmanager.secretAccessor --quiet >/dev/null
echo "SAVED: $NAME"

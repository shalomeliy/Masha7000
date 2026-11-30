#!/bin/bash
# Puts one secret into Secret Manager (stored only in Tel Aviv) with a hidden prompt; the server's account may read it.
#   bash deploy/cloudrun/secret.sh SOURCE_REDIS_URL
set -euo pipefail
gcloud config set project masha7000 >/dev/null 2>&1
NAME=${1:?name}
P=masha7000
RUN_SA=masha7000-run@$P.iam.gserviceaccount.com
read -s -r -p "Paste $NAME and press Enter (it will not show): " V; echo
[ -n "$V" ] || { echo "nothing pasted"; exit 1; }
# Forgive what a copy usually brings along: NAME= in front, quotes, spaces.
V=$(printf '%s' "$V" | sed -E 's/^[A-Za-z_]+=//; s/^["'"'"' ]+//; s/["'"'"' ]+$//')
# Pasted twice by accident (Ctrl+V and a right-click paste): keep one copy.
H=$(( ${#V} / 2 ))
if (( ${#V} % 2 == 0 )) && [[ "${V:0:H}" == "${V:H}" ]]; then V=${V:0:H}; echo "(it was pasted twice; kept one copy)"; fi
if [[ "$NAME" == *REDIS_URL ]]; then
  case "$V" in
    *redis://*redis://*|*rediss://*rediss://*) echo "NOT SAVED: two addresses were pasted. Paste only one."; exit 1 ;;
    redis://*|rediss://*) ;;
    *\**) echo "NOT SAVED: these are the stars Vercel shows. Click the eye icon first, then copy."; exit 1 ;;
    *) echo "NOT SAVED: it should start with redis://. Copy the whole line value from Vercel."; exit 1 ;;
  esac
fi
gcloud secrets describe "$NAME" --project $P >/dev/null 2>&1 || \
  gcloud secrets create "$NAME" --project $P --replication-policy=user-managed --locations=me-west1 --quiet >/dev/null
printf '%s' "$V" | gcloud secrets versions add "$NAME" --project $P --data-file=- --quiet >/dev/null
gcloud secrets add-iam-policy-binding "$NAME" --project $P --member "serviceAccount:$RUN_SA" --role roles/secretmanager.secretAccessor --quiet >/dev/null
echo "SAVED: $NAME (starts with ${V:0:8}, ${#V} characters)"

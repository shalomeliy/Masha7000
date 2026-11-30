#!/bin/bash
# Lists (names only) every setting or secret of the Tel Aviv service that still holds Vercel's "[SENSITIVE]"
# placeholder instead of a real value. Never prints a value.
#   bash deploy/cloudrun/check.sh
set -uo pipefail
gcloud config set project masha7000 >/dev/null 2>&1
BAD=0
for s in $(gcloud secrets list --format='value(name)'); do
  v=$(gcloud secrets versions access latest --secret="$s" 2>/dev/null)
  if [ "$v" = "[SENSITIVE]" ] || [ -z "$v" ]; then echo "BAD secret: $s"; BAD=1; else echo "ok secret: $s"; fi
done
gcloud run services describe masha7000 --region me-west1 --format=json | node -e '
  const s = JSON.parse(require("fs").readFileSync(0, "utf8"))
  for (const e of s.spec.template.spec.containers[0].env ?? []) {
    if (e.valueFrom) console.log(`secret on service: ${e.name}`)
    else console.log(`${e.value === "[SENSITIVE]" || !e.value ? "BAD" : "ok"} setting: ${e.name}`)
  }'

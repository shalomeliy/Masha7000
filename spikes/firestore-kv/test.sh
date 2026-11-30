#!/bin/sh
# Run in Cloud Shell from this folder after deploy.sh: sh test.sh
# Runs the checks twice (the first one includes waking the server up) and prints a short summary.
URL=$(gcloud run services describe kv-spike --region me-west1 --format 'value(status.url)')
TOK=$(gcloud auth print-identity-token)
for i in 1 2; do
  echo "=== run $i ==="
  curl -s -H "Authorization: Bearer $TOK" "$URL/run" > /tmp/kv-run.json
  jq -r '"passed: \(.passed)  total: \(.totalMs) ms",
         (.checks | to_entries[] | select(.value != "ok") | "  \(.key): \(.value)"),
         (.ms | to_entries[] | "  \(.key): \(.value | tostring)")' /tmp/kv-run.json 2>/dev/null || cat /tmp/kv-run.json
done

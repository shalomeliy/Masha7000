#!/bin/sh
# Run in Cloud Shell when the spike is done: sh cleanup.sh   (removes everything deploy.sh made)
P=masha7000
SA=kv-spike@$P.iam.gserviceaccount.com
gcloud run services delete kv-spike --region me-west1 --quiet
gcloud firestore databases delete --database=kv-spike --quiet
gcloud projects remove-iam-policy-binding $P --member serviceAccount:$SA --role roles/datastore.user --condition=None --quiet >/dev/null
gcloud iam service-accounts delete $SA --quiet
echo "CLEANED"

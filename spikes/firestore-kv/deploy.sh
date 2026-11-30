#!/bin/sh
# Run in Cloud Shell from this folder: sh deploy.sh
# Makes a separate test database "kv-spike" in Tel Aviv (the app's data is not touched),
# a service account that may use it, and a private Cloud Run service that only you can call.
set -e
P=masha7000
SA=kv-spike@$P.iam.gserviceaccount.com
gcloud config set project $P
gcloud services enable firestore.googleapis.com run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com
gcloud firestore databases describe --database=kv-spike >/dev/null 2>&1 || \
  gcloud firestore databases create --database=kv-spike --location=me-west1 --type=firestore-native
gcloud iam service-accounts describe $SA >/dev/null 2>&1 || \
  gcloud iam service-accounts create kv-spike --display-name "Firestore KV spike (delete after)"
gcloud projects add-iam-policy-binding $P --member serviceAccount:$SA --role roles/datastore.user --condition=None --quiet >/dev/null
gcloud run deploy kv-spike --source . --region me-west1 --service-account $SA \
  --max-instances 1 --timeout 300 --no-allow-unauthenticated \
  --set-env-vars FIRESTORE_DB=kv-spike --quiet
echo "DEPLOYED. Now: sh test.sh"

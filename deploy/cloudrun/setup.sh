#!/bin/bash
# Stage 3, step 6 (docs/plans/israel-stage3-PLAN.md). Run ONCE in Cloud Shell, from the repo folder:
#   bash deploy/cloudrun/setup.sh
# Makes, in Tel Aviv (me-west1): the Firestore database, the image store, the server's service account
# (Firestore + Vertex only), the deploy account, and GitHub's keyless sign-in (only master of this repo).
# Safe to run again: it skips what is already there. Touches nothing of Vercel or Upstash.
set -euo pipefail
P=masha7000
N=972344470234
R=me-west1
REPO=shalomeliy/SmartShift
RUN_SA=masha7000-run@$P.iam.gserviceaccount.com
DEPLOY_SA=masha7000-deploy@$P.iam.gserviceaccount.com
q() { "$@" --quiet >/dev/null; }

gcloud config set project $P
gcloud services enable run.googleapis.com firestore.googleapis.com artifactregistry.googleapis.com \
  secretmanager.googleapis.com iamcredentials.googleapis.com sts.googleapis.com aiplatform.googleapis.com logging.googleapis.com

LOC=$(gcloud firestore databases describe --database='(default)' --format='value(locationId)' 2>/dev/null || true)
if [ -z "$LOC" ]; then
  gcloud firestore databases create --database='(default)' --location=$R --type=firestore-native
elif [ "$LOC" != "$R" ]; then
  echo "STOP: the (default) Firestore database already exists in $LOC, not in $R. Send this line to Claude."; exit 1
fi
# Expired keys are deleted by Google (up to a day late; the server checks expiry itself).
gcloud firestore fields ttls update exp --collection-group=kv --enable-ttl --database='(default)' --async --quiet

gcloud artifacts repositories describe app --location=$R >/dev/null 2>&1 || \
  gcloud artifacts repositories create app --repository-format=docker --location=$R --description="SmartShift app images"

for sa in masha7000-run masha7000-deploy; do
  gcloud iam service-accounts describe $sa@$P.iam.gserviceaccount.com >/dev/null 2>&1 || gcloud iam service-accounts create $sa
done
for role in roles/datastore.user roles/aiplatform.user roles/logging.logWriter; do
  q gcloud projects add-iam-policy-binding $P --member serviceAccount:$RUN_SA --role $role --condition=None
done
for role in roles/run.admin roles/artifactregistry.writer; do
  q gcloud projects add-iam-policy-binding $P --member serviceAccount:$DEPLOY_SA --role $role --condition=None
done
q gcloud iam service-accounts add-iam-policy-binding $RUN_SA --member serviceAccount:$DEPLOY_SA --role roles/iam.serviceAccountUser

gcloud iam workload-identity-pools describe github --location=global >/dev/null 2>&1 || \
  gcloud iam workload-identity-pools create github --location=global --display-name="GitHub Actions"
gcloud iam workload-identity-pools providers describe github-oidc --workload-identity-pool=github --location=global >/dev/null 2>&1 || \
  gcloud iam workload-identity-pools providers create-oidc github-oidc --workload-identity-pool=github --location=global \
    --issuer-uri=https://token.actions.githubusercontent.com \
    --attribute-mapping=google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref \
    --attribute-condition="assertion.repository=='$REPO' && assertion.ref=='refs/heads/master'"
q gcloud iam service-accounts add-iam-policy-binding $DEPLOY_SA --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/$N/locations/global/workloadIdentityPools/github/attribute.repository/$REPO"

echo
echo "GCP_WIF_PROVIDER=projects/$N/locations/global/workloadIdentityPools/github/providers/github-oidc"
echo "GCP_DEPLOY_SA=$DEPLOY_SA"
echo "(and VITE_GOOGLE_CLIENT_ID, the same public id as on Vercel)"
echo "SETUP DONE"

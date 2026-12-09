#!/bin/bash
# Deploy the whole application: infrastructure, then the frontend built with the new API URLs.
# Optional: ALARM_EMAIL=you@example.com ./deploy-all.sh  (e-mail for the high-load alarm)
set -e

CONTEXT=""
if [ -n "$ALARM_EMAIL" ]; then CONTEXT="-c alarmEmail=$ALARM_EMAIL"; fi

echo "1. Deploying the infrastructure..."
npx cdk deploy VotingStack $CONTEXT --outputs-file outputs.json --require-approval never

echo "2. Writing frontend/.env.local from the stack outputs..."
node scripts/generate-config.js

echo "3. Building the frontend..."
(cd frontend && npm ci && npm run build)

echo "4. Uploading the frontend (the deployment also invalidates the CloudFront cache)..."
npx cdk deploy VotingStack $CONTEXT --outputs-file outputs.json --require-approval never

echo "Done. Site: https://$(node -p "require('./outputs.json').VotingStack.SiteUrl")"

#!/bin/bash
set -e

echo "1. Deploying Infrastructure..."
mkdir -p frontend/dist
touch frontend/dist/index.html
npx cdk deploy VotingStack --outputs-file outputs.json --require-approval never

echo "2. Generating Frontend Config..."
node scripts/generate-config.js

echo "3. Building Frontend..."
cd frontend
rm -rf dist
npm run build
cd ..

echo "4. Deploying Frontend Assets..."
# We run deploy again. Since bucket deployment hash changes (due to new build), it will upload new assets.
npx cdk deploy VotingStack --require-approval never

# Get Distribution ID
DIST_ID=$(aws cloudfront list-distributions --query "DistributionList.Items[?Aliases.Items!=null] | [0].Id" --output text)

if [ "$DIST_ID" != "None" ] && [ "$DIST_ID" != "" ]; then
    echo "5. Invalidating CloudFront Cache ($DIST_ID)..."
    aws cloudfront create-invalidation --distribution-id $DIST_ID --paths "/*"
else
    echo "WARNING: Could not find Distribution ID to invalidate."
fi

echo "Done! Site is up to date."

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

echo "Done! Site is up to date."

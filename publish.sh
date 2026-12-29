#!/usr/bin/env bash
# Builds and publishes NT-IMS. Run in Google Cloud Shell as the project owner.
set -euo pipefail
cd "$(dirname "$0")"
git pull -q --ff-only
npm ci --silent
npm test
npm run build
npx firebase deploy --only hosting,firestore --non-interactive

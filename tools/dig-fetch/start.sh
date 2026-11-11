#!/bin/bash
# Start the dig-fetch watcher. Installs Playwright + Chromium the first time.
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -d node_modules/playwright ]; then
  echo "First run: installing Playwright…"
  npm install --no-fund --no-audit
  npx playwright install chromium
fi
exec node dig-fetch.mjs "$@"

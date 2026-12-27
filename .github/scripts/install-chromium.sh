#!/usr/bin/env bash
# Installs Playwright's Chromium and its system libraries. Run it from extension/.
# The runner's package index is sometimes half downloaded ("Unable to locate package"), so refresh it and try again.
set -uo pipefail
for attempt in 1 2 3; do
  npx playwright-core install --with-deps chromium && exit 0
  echo "attempt $attempt failed"
  [ "$attempt" = 3 ] || { sleep $((attempt * 20)); sudo rm -rf /var/lib/apt/lists/*; }
done
exit 1

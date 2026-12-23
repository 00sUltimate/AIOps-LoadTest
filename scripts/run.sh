#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ -z "${BASE_URL:-}" && -f .env ]]; then
  BASE_URL="$(sed -n 's/^BASE_URL=//p' .env | head -n 1 | tr -d '\r')"
fi
export BASE_URL="${BASE_URL:?Set BASE_URL or copy .env.example to .env}"
exec k6 run --no-usage-report k6/tests/smoke.js

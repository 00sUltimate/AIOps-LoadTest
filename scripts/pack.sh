#!/usr/bin/env bash
# Session Manager에서 풀 수 있도록 테스트 코드와 검색어만 묶는다.
set -euo pipefail
cd "$(dirname "$0")/.."
tar -czf - k6/config/env.js k6/api/place.js k6/scenarios/search.js \
  k6/tests/smoke.js k6/tests/load.js data/keywords.json scripts/run.sh |
  base64 | tr -d '\r\n'
printf '\n'

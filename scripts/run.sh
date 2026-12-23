#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ -z "${BASE_URL:-}" && -f .env ]]; then
  BASE_URL="$(sed -n 's/^BASE_URL=//p' .env | head -n 1 | tr -d '\r')"
fi
export BASE_URL="${BASE_URL:?Set BASE_URL or copy .env.example to .env}"
case "${1:-smoke}" in
  smoke|load|browse|login|plan|user-flow) test_name="${1:-smoke}" ;;
  *) echo 'Usage: bash scripts/run.sh [smoke|load|browse|login|plan|user-flow]' >&2; exit 2 ;;
esac
exec k6 run --no-usage-report "k6/tests/$test_name.js"

#!/usr/bin/env bash
set -euo pipefail
# current 링크가 전환돼도 실행 중인 테스트는 같은 릴리스에서 모듈을 읽는다.
cd -P "$(dirname "$0")/.."
if [[ -z "${BASE_URL:-}" && -f .env ]]; then
  BASE_URL="$(sed -n 's/^BASE_URL=//p' .env | head -n 1 | tr -d '\r')"
fi
export BASE_URL="${BASE_URL:?Set BASE_URL or copy .env.example to .env}"
case "${1:-smoke}" in
  smoke|load|stress|spike|browse|login|plan|user-flow) test_name="${1:-smoke}" ;;
  recovery)
    test_name=recovery
    export FAULT_TARGET="${2:?Choose ecs, ec2 or database}"
    ;;
  *) echo 'Usage: bash scripts/run.sh [smoke|load|stress|spike|browse|login|plan|user-flow|recovery TARGET]' >&2; exit 2 ;;
esac
exec k6 run --no-usage-report "k6/tests/$test_name.js"

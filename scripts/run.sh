#!/usr/bin/env bash
set -euo pipefail
invocation_dir=$PWD
# current 링크가 전환돼도 실행 중인 테스트는 같은 릴리스에서 모듈을 읽는다.
cd -P "$(dirname "$0")/.."
if [[ -z "${BASE_URL:-}" && -f .env ]]; then
  BASE_URL="$(sed -n 's/^BASE_URL=//p' .env | head -n 1 | tr -d '\r')"
fi
export BASE_URL="${BASE_URL:?Set BASE_URL or copy .env.example to .env}"
unset LOAD_PROFILE
case "${1:-smoke}" in
  smoke|load|stress|spike|browse|login|plan|user-flow) test_name="${1:-smoke}" ;;
  capacity|autoscaling|spike-large|mixed-load|soak|spike-1000|spike-3000|capacity-1000)
    export LOAD_PROFILE="$1"
    test_name=load
    if [[ "$1" == mixed-load ]]; then test_name=user-flow; fi
    export RUN_ID="${RUN_ID:-$(date -u +%Y%m%dT%H%M%SZ)-$$}"
    if [[ -n "${REPORT_PATH:-}" && "$REPORT_PATH" != /* ]]; then
      export REPORT_PATH="$invocation_dir/$REPORT_PATH"
    fi
    ;;
  recovery)
    test_name=recovery
    export FAULT_TARGET="${2:?Choose ecs, ec2 or database}"
    ;;
  *) echo 'Usage: bash scripts/run.sh [smoke|load|stress|spike|browse|login|plan|user-flow|recovery TARGET|capacity|autoscaling|spike-large|mixed-load|soak|spike-1000|spike-3000|capacity-1000]' >&2; exit 2 ;;
esac
exec k6 run --no-usage-report "k6/tests/$test_name.js"

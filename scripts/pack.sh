#!/usr/bin/env bash
# Session Manager에서 풀 수 있도록 테스트 코드와 검색어만 묶는다.
set -euo pipefail
cd "$(dirname "$0")/.."
tar -czf - k6/config/{env,accounts,workload}.js k6/api/{auth,client,place,plan}.js \
  k6/scenarios/{login,plan,search,search-traffic}.js \
  k6/tests/{smoke,load,stress,spike,recovery,browse,login,plan,user-flow}.js \
  data/keywords.json data/users.example.json scripts/run.sh |
  base64 | fold -w 76

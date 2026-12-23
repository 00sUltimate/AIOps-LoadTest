#!/usr/bin/env bash
# 인자 없이 실행하면 기존 Session Manager용 Base64, --archive는 S3용 바이너리.
set -euo pipefail
cd "$(dirname "$0")/.."
files=(
  k6/config/{env,accounts,workload}.js k6/api/{auth,client,place,plan}.js
  k6/scenarios/{login,plan,search,search-traffic}.js
  k6/tests/{smoke,load,stress,spike,recovery,browse,login,plan,user-flow}.js
  data/keywords.json data/users.example.json scripts/run.sh
)
for file in "${files[@]}"; do
  [[ -f "$file" && ! -L "$file" ]] || { echo "Missing or linked file: $file" >&2; exit 1; }
done
case "${1:-}" in
  --archive) tar --mtime=@0 --owner=0 --group=0 --numeric-owner --mode=0644 -czf - "${files[@]}" ;;
  '') tar -czf - "${files[@]}" | base64 | fold -w 76 ;;
  *) echo 'Usage: bash scripts/pack.sh [--archive]' >&2; exit 2 ;;
esac

#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
archive=${1:-"$tmp/bundle.tar.gz"}
bash scripts/pack.sh --archive > "$archive"
tar -tzf "$archive" | sort > "$tmp/bundled"
{
  git ls-files 'k6/*.js'
  printf '%s\n' data/keywords.json data/users.example.json scripts/run.sh
} | sort > "$tmp/expected"
diff -u "$tmp/expected" "$tmp/bundled"
bash scripts/pack.sh | base64 -d | tar -tzf - | sort | diff -u "$tmp/bundled" -
tar -xzf "$archive" -C "$tmp"
cd "$tmp"
bash -n scripts/run.sh
echo '[{"email":"example@example.invalid","password":"fixture"}]' > users.json
for script in k6/tests/*.js; do
  k6 inspect -e BASE_URL=http://127.0.0.1 -e FAULT_TARGET=ec2 \
    -e ALLOW_PLAN_WRITES=true -e K6_USERS_FILE="$PWD/users.json" "$script" >/dev/null
done

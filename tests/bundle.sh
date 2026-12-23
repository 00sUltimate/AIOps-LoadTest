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

# Check the runner's routing without generating load. k6 inspect only initializes the script.
export BASE_URL=http://127.0.0.1 ALLOW_LARGE_LOAD=true ALLOW_PLAN_WRITES=true
export K6_USERS_FILE="$PWD/users.json" VUS=1
export K6_REAL
K6_REAL=$(command -v k6)
mkdir "$tmp/bin"
cat > "$tmp/bin/k6" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
[[ "$1" == run && "$2" == --no-usage-report && "$LOAD_PROFILE" == "$expected" ]]
exec "$K6_REAL" inspect --include-system-env-vars "$3" > /dev/null
EOF
chmod +x "$tmp/bin/k6"
export PATH="$tmp/bin:$PATH"
for expected in capacity autoscaling spike-large mixed-load soak spike-1000 spike-3000 capacity-1000; do
  export expected
  bash scripts/run.sh "$expected"
done

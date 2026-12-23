#!/usr/bin/env bash
set -euo pipefail

version=v2.4.0
case "$(uname -sm)" in
  "Linux x86_64")
    arch=amd64
    sha=5a5ecf23529ccf93135bc7e5b0c1cd5126ecf5f2672e22eed1556a0ab74abb87 ;;
  "Linux aarch64"|"Linux arm64")
    arch=arm64
    sha=7bb415f59d81ad649a86f6da6b3e1bd2e4e64e84909deef13e9bca70608abccb ;;
  *) echo 'Expected Linux x86_64 or arm64' >&2; exit 1 ;;
esac

prefix="${K6_INSTALL_DIR:-/usr/local/bin}"
if [[ -x "$prefix/k6" ]] && "$prefix/k6" version | grep -Fq "k6 $version "; then
  "$prefix/k6" version
  exit 0
fi

tmp="$(mktemp -d)"
trap 'rm -rf -- "$tmp"' EXIT
name="k6-$version-linux-$arch"
curl --fail --silent --show-error --location --proto '=https' --retry 3 \
  --connect-timeout 10 --max-time 120 \
  "https://github.com/grafana/k6/releases/download/$version/$name.tar.gz" \
  -o "$tmp/k6.tar.gz"
printf '%s  %s\n' "$sha" "$tmp/k6.tar.gz" | sha256sum --check -
tar -xzf "$tmp/k6.tar.gz" -C "$tmp" "$name/k6"
install -d "$prefix"
install -m 0755 "$tmp/$name/k6" "$prefix/k6"
"$prefix/k6" version

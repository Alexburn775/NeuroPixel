#!/bin/sh
set -eu
case "${1-}" in
  ""|--check) ;;
  *) echo "usage: sh wasm/build.sh [--check]" >&2; exit 2 ;;
esac
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
"${ZIG:-zig}" cc -target wasm32-freestanding -nostdlib -O3 -fno-stack-protector -Wl,--no-entry -Wl,--export=run -Wl,--export=__heap_base -s np2.c -o "$tmp/np2.wasm"
node -e 'console.log(JSON.stringify(require("fs").readFileSync(process.argv[1]).toString("base64")))' "$tmp/np2.wasm" > "$tmp/np2.json"
if [ "${1-}" = --check ]; then
  cmp "$tmp/np2.json" np2.json
  echo "NP2 WASM matches"
else
  cp "$tmp/np2.json" np2.json
fi

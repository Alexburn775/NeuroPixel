#!/bin/sh
set -eu
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
"${ZIG:-zig}" cc -target wasm32-freestanding -nostdlib -O3 -fno-stack-protector -Wl,--no-entry -Wl,--export=run -Wl,--export=__heap_base -s np2.c -o "$tmp/np2.wasm"
node -e 'console.log(JSON.stringify(require("fs").readFileSync(process.argv[1]).toString("base64")))' "$tmp/np2.wasm" > np2.json

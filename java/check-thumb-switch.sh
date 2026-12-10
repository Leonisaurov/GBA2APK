#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
tmp=$(mktemp -d);trap 'rm -rf "$tmp"' EXIT
node - "$tmp/game.gba" <<'JS'
const b=Buffer.alloc(1024);
for(const [a,w] of [[0,0xea00007e],[0x200,0xe59f0000],[0x204,0xe12fff10],[0x208,0x08000221],
 [0x230,0x08000234],[0x234,0x08000250],[0x238,0x08000260]])b.writeUInt32LE(w,a);
for(const [a,h] of [[0x220,0x2001],[0x222,0x0080],[0x224,0x4902],[0x226,0x1840],[0x228,0x6800],[0x22a,0x4687],
 [0x250,0x272a],[0x252,0xe7fe],[0x260,0x275a],[0x262,0xe7fe]])b.writeUInt16LE(h,a);
require("fs").writeFileSync(process.argv[2],b);
JS
out=$(RECOMP_BLOCKS=100 bash "$root/java/test.sh" --rom "$tmp/game.gba" "$root/tools/profile-empty.json" 1)
grep -E '^FRAME 1 PC=08000262 .*R7=90 ' <<< "$out"
echo 'PASS Thumb even-address switch table'

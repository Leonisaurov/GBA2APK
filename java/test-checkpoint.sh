#!/usr/bin/env bash
# Non-game regression: compare separate JVMs at exact frame boundaries.
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/java/tests/fixture.js" "$tmp/synthetic.gba"
keys='4:10,20:00,21:80,25:00,30:01,36:00'
GBA2APK_KEYS="$keys" GBA2APK_SNAPSHOT_DIR="$tmp/snapshots" GBA2APK_SNAPSHOT_FRAMES=12,39 \
  GBA2APK_WRITE_SAVE="$tmp/cold.sav" GBA2APK_COVERAGE_FILE="$tmp/blocks.txt" \
  bash "$root/java/probe-detached.sh" "$tmp/synthetic.gba" "$tmp/cold" 40 "$root/tools/tests/host_profile.json"
test "$(ls -1 "$tmp/snapshots" | sort | tr '\n' ' ')" = 'frame-12.state frame-39.state '
test "$(wc -l < "$tmp/blocks.txt")" -gt 1
grep -Eq '^0x08[0-9a-f]{6}$' "$tmp/blocks.txt"
for frame in 12 39; do
  # probe-detached.sh is intentionally cold-only. Reuse its verified
  # detached classes and empty input, but launch a distinct JVM for replay.
  mkdir "$tmp/run-$frame"
  GBA2APK_REQUIRE_DETACHED=0 GBA2APK_KEYS="$keys" GBA2APK_RESUME="$tmp/snapshots/frame-$frame.state" \
    GBA2APK_WRITE_SAVE="$tmp/$frame.sav" "${j}java" -cp "$tmp/cold/classes" com.gba2apk.game.Headless \
    "$tmp/cold/runtime-empty" --raw 40 "$tmp/run-$frame/last.ppm" > "$tmp/run-$frame/run.log" 2>&1
  cmp "$tmp/cold/last.ppm" "$tmp/run-$frame/last.ppm"
  cmp "$tmp/cold.sav" "$tmp/$frame.sav"
  awk -v frame="$frame" '$1=="FRAME" && $2>frame' "$tmp/cold/run.log" > "$tmp/expected"
  awk '$1=="FRAME"' "$tmp/run-$frame/run.log" > "$tmp/actual"
  cmp "$tmp/expected" "$tmp/actual"
done
cp "$tmp/snapshots/frame-12.state" "$tmp/corrupt.state"
printf '\xff' | dd of="$tmp/corrupt.state" bs=1 seek=500 conv=notrunc status=none
if GBA2APK_RESUME="$tmp/corrupt.state" "${j}java" -cp "$tmp/cold/classes" com.gba2apk.game.Headless \
    "$tmp/cold/runtime-empty" --raw 40 > "$tmp/rejected" 2>&1; then
  echo "El snapshot corrupto se aceptó" >&2; exit 1
fi
grep -Fq 'Punto de control dañado' "$tmp/rejected"
echo "PASS exact frames 12 and 39: same execution trace, frame and SRAM; corrupted snapshot rejected"


# The same arnés reports coverage even on failure, without counting the
# block that attempted to read an opaque/untranslated cartridge span.
node - "$tmp/opaque.gba" <<'JS'
const b=Buffer.alloc(1024);
const w=(p,v)=>b.writeUInt32LE(v,p);
w(0,0xea00007e);b[0xb2]=0x96;
w(0x200,0xea000006);w(0x220,0xe59f1008);w(0x224,0xe5912000);
w(0x228,0xeafffffe);w(0x230,0x08000300);w(0x300,0x91ac852d);
require("node:fs").writeFileSync(process.argv[2],b);
JS
if GBA2APK_COVERAGE_FILE="$tmp/partial.txt" bash "$root/java/probe-detached.sh" "$tmp/opaque.gba" "$tmp/rejected-opaque" 2;then
  echo 'La lectura fuera del contrato quedó aceptada' >&2; exit 1
fi
grep -Fq 'lectura de cartucho no traducida: 0x8000300' "$tmp/rejected-opaque/run.log"
grep -Fxq '0x08000200' "$tmp/partial.txt"
if grep -Fxq '0x08000220' "$tmp/partial.txt";then
    echo 'La cobertura incluyó un bloque abortado' >&2; exit 1
fi
echo 'PASS detached run counts completed dispatches and excludes the first failing block'

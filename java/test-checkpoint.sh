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
  GBA2APK_KEYS="$keys" GBA2APK_RESUME="$tmp/snapshots/frame-$frame.state" GBA2APK_WRITE_SAVE="$tmp/$frame.sav" \
    bash "$root/java/probe-detached.sh" "$tmp/synthetic.gba" "$tmp/run-$frame" 40 "$root/tools/tests/host_profile.json"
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

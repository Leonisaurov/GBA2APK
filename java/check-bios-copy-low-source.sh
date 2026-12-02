#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/bios-copy-low-source.js" "$d/guest.gba" "$d/expected.json"
node "$root/tools/recompiler.js" "$d/guest.gba" 128 --java-dir "$d/gen" --profile "$root/tools/profile-empty.json" --no-cartridge
sources=("$d"/gen/*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/Headless.java")
if command -v "${j}javac" >/dev/null; then
    "${j}javac" --release 8 -d "$d/classes" "${sources[@]}"
else
    "${j}java" com.sun.tools.javac.Main -source 8 -target 8 -d "$d/classes" "${sources[@]}"
fi
rm "$d/guest.gba"; : > "$d/empty"
env -u GBA2APK_RESUME -u GBA2APK_LOAD_SAVE -u GBA2APK_WRITE_SAVE -u GBA2APK_KEYS -u GBA2APK_SNAPSHOT_DIR -u GBA2APK_SNAPSHOT_FRAMES GBA2APK_REQUIRE_DETACHED=1 \
    "${j}java" -cp "$d/classes" com.gba2apk.game.Headless "$d/empty" --raw 3 "$d/out.ppm" > "$d/runtime.log"
grep -Fxq 'GBA2APK_DETACHED_COMPLETE frames=3' "$d/runtime.log"
python3 - "$d" <<'PY'
import json
from pathlib import Path
import sys
d=Path(sys.argv[1])
expected=json.loads((d/'expected.json').read_text())
header=b'P6\n240 160\n255\n'
data=(d/'out.ppm').read_bytes()
assert data.startswith(header)
v=data[len(header):len(header)+3*len(expected)]
out=[(v[i]>>3)|((v[i+1]>>3)<<5)|((v[i+2]>>3)<<10) for i in range(0,len(v),3)]
mismatches=[(i,hex(a),hex(b)) for i,(a,b) in enumerate(zip(out,expected)) if a!=b]
assert len(out)==len(expected) and not mismatches, mismatches
print('PASS ARM CpuSet halfword/word and FastSet: lower source preserves canaries; valid WRAM transfers still work')
PY

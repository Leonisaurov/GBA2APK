#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
if [[ $# != 1 ]]; then echo "Usage: $0 /path/to/trusted/mgba_libretro.so" >&2;exit 2;fi
core=$(realpath -e "$1")
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d/fixture.gba" <<'JS'
const b=Buffer.alloc(2048),write=(p,w)=>b.writeUInt32LE(w>>>0,p);
write(0,0xea00002e);b[0xb2]=0x96;
let p=0xc0;
for(const opcode of [
    0xe3a01404,0xe3a02405, // DISPCNT and PRAM addresses
    0xe3a00080,0xe1c100b0, // force blank explicitly
    0xe3a0001f,0xe1c200b0, // bright red backdrop
    0xe1d100b6,0xe3500050,0x1afffffc, // wait until VCOUNT is 80
    0xe3a00000,0xe1c100b0,0xeafffffe // clear blank and hold backdrop
]){write(p,opcode);p+=4;}
require("node:fs").writeFileSync(process.argv[2],b);
JS
python3 - "$d" <<'PY'
from pathlib import Path
import sys
d = Path(sys.argv[1])
header = b"P6\n240 160\n255\n"
red = b"\xff\x00\x00" * 240
white = b"\xff\xff\xff" * 240
(d / "mixed.ppm").write_bytes(header + white * 80 + red * 80)
(d / "red.ppm").write_bytes(header + red * 160)
PY
python3 "$root/tools/tests/compare_mgba.py" "$core" "$d/fixture.gba" "$d/mixed.ppm" --frames 2
python3 "$root/tools/tests/compare_mgba.py" "$core" "$d/fixture.gba" "$d/red.ppm" --frames 3
node "$root/tools/recompiler.js" "$d/fixture.gba" 60 --java-dir "$d/gen" \
    --profile "$root/tools/profile-empty.json" --no-cartridge
if command -v "${j}javac" >/dev/null; then
    jc=("${j}javac" --release 8)
else
    jc=("${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8)
fi
"${jc[@]}" -d "$d/classes" "$d/gen/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/Headless.java" \
    "$root/java/tests/VisibleForcedBlankProbe.java"
rm "$d/fixture.gba"; : > "$d/empty"
"${j}java" -cp "$d/classes" com.gba2apk.game.VisibleForcedBlankProbe
GBA2APK_CAPTURE_DIR="$d" GBA2APK_CAPTURE_INTERVAL=1 \
    "${j}java" -cp "$d/classes" com.gba2apk.game.Headless "$d/empty" --raw 4
cmp "$d/red.ppm" "$d/frame-0004.ppm"
# Hosts may label the very first scanout differently. Phase alignment
# cannot explain away a complete lack of the transient picture.
for f in "$d"/frame-*.ppm; do
    if cmp -s "$f" "$d/mixed.ppm"; then echo "PASS detached visible forced-blank transition"; exit 0;fi
done
echo "FAIL detached: stable red matches mGBA, but no frame preserves prior scanlines of forced blank" >&2
exit 1

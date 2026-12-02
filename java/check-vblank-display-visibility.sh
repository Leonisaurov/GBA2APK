#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
if [[ $# != 1 ]]; then echo "Usage: $0 /path/to/trusted/mgba_libretro.so" >&2;exit 2;fi
core=$(realpath -e "$1")
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d/fixture.gba" <<'JS'
const b=Buffer.alloc(2048),ops=[],fix=[],pool=0x220;
const op=(...words)=>ops.push(...words),lit=(r,value)=>{fix.push([ops.length,r,value]);op(0);};
const wait=line=>op(0xe1d100b6,0xe3500000|line,0x1afffffc);
lit(1,0x04000000);lit(2,0x05000000);lit(3,0x06000000);
op(0xe3a00000,0xe1c100b0,0xe3a0001f,0xe1c200b0);
lit(0,0x03e0);op(0xe1c200b2); // red backdrop, green tile palette entry
lit(0,0x1f00);op(0xe1c100b8); // BG0 tile map at screen block 31
lit(0,0x11111111);op(0xe3a04008,0xe4830004,0xe2544001,0x1afffffc); // green tile 0
wait(160);wait(0);wait(160); // idle field and then one full visible field
op(0xe3a00c01,0xe1c100b0,0xeafffffe); // enable BG0 only, no forced blank
b.writeUInt32LE(0xea00002e,0);b[0xb2]=0x96;
fix.forEach(([i,r,v],n)=>{
    const address=pool+4*n;
    ops[i]=0xe59f0000|(r<<12)|(address-(0xc0+i*4+8));b.writeUInt32LE(v,address);
});
ops.forEach((v,i)=>b.writeUInt32LE(v>>>0,0xc0+i*4));
require("node:fs").writeFileSync(process.argv[2],b);
JS
python3 - "$d" <<'PY'
from pathlib import Path
import sys
d = Path(sys.argv[1])
header = b"P6\n240 160\n255\n"
(d / "red.ppm").write_bytes(header + b"\xff\x00\x00" * 38400)
(d / "green.ppm").write_bytes(header + b"\x00\xff\x00" * 38400)
PY
python3 "$root/tools/tests/compare_mgba.py" "$core" "$d/fixture.gba" "$d/red.ppm" --frames 2
python3 "$root/tools/tests/compare_mgba.py" "$core" "$d/fixture.gba" "$d/green.ppm" --frames 3
node "$root/tools/recompiler.js" "$d/fixture.gba" 80 --java-dir "$d/gen" \
    --profile "$root/tools/profile-empty.json" --no-cartridge
if command -v "${j}javac" >/dev/null; then
    jc=("${j}javac" --release 8)
else
    jc=("${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8)
fi
"${jc[@]}" -d "$d/classes" "$d/gen/"*.java "$root"/java/src/com/gba2apk/game/*.java \
    "$root/java/tests/VBlankDisplayVisibilityProbe.java"
rm "$d/fixture.gba"
"${j}java" -cp "$d/classes" com.gba2apk.game.VBlankDisplayVisibilityProbe

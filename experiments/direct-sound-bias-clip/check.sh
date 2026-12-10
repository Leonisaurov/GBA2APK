#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 1 ]] || { echo "Usage: $0 TRUSTED_MGBA_0.10.5_LIBRETRO" >&2; exit 2; }
source=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(realpath "${GBA2APK_ROOT:-$source/../..}")
core=$(realpath "$1")
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
if command -v "${j}javac" >/dev/null; then compiler=("${j}javac" --release 8)
else compiler=("${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8); fi
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT; cd "$d"
while read -r n a b bias ctrl; do
 node "$source/guest.js" "$n.gba" "$a" "$b" "$bias" "$ctrl"
 timeout 15s python3 "$source/raw-ref.py" "$core" "$n.gba" > "$n.ref"
 timeout 15s node "$root/tools/recompiler.js" "$n.gba" 80 --java-dir "$n-gen" --profile "$root/tools/profile-empty.json" --no-cartridge
 rm "$n.gba"
 timeout 40s "${compiler[@]}" -d "$n-cls" "$n-gen/"*.java "$root/java/src/com/gba2apk/game/"*.java "$root/java/FifoAudioOracleProbe.java"
 GBA2APK_REQUIRE_DETACHED=1 timeout 15s "${j}java" -cp "$n-cls" com.gba2apk.game.FifoAudioOracleProbe "$n.pcm" 32768
done < "$source/cases.txt"
python3 - "$source/cases.txt" <<'PY'
from pathlib import Path
import struct, sys
levels = (224,112,-224,508,-512,255,255,-256,511,-512,511,800)
lines=Path(sys.argv[1]).read_text().splitlines()
assert len(lines)==len(levels)
for line,expect in zip(lines,levels):
    name,*_ = line.split()
    pcm=Path(name+'.pcm').read_bytes()
    samples=struct.unpack('<'+'h'*(len(pcm)//2),pcm)[2048:6144]
    assert len(samples)==4096 and all(x==32*expect for x in samples),(name,expect)
    lr=tuple(map(int,Path(name+'.ref').read_text().split()))
    expected_ref=(400,400) if name=='split' else (expect,0) if name=='dual_left' else (expect,expect)
    assert lr==tuple(v*48 for v in expected_ref),(name,lr,expected_ref)
    print(name,*expected_ref,expect)
print('PASS: normalized Direct Sound gain/rails and split-routing bypass')
PY

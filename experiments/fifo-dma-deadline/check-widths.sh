#!/usr/bin/env bash
set -Eeuo pipefail
src=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
[[ $# == 1 ]] || { echo "Usage: $0 TRUSTED_MGBA_0.10.5_LIBRETRO" >&2; exit 2; }
r=$(realpath "${GBA2APK_ROOT:-$src/../..}"); core=$(realpath "$1"); arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}; j="${JAVA_HOME:+$JAVA_HOME/bin/}"
if command -v "${j}javac" >/dev/null; then compiler=("${j}javac" --release 8)
else compiler=("${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8); fi
p=$(mktemp -d); trap 'rm -rf "$p"' EXIT; cd "$p"
for spec in lo:128:0:1:0:0 hi:128:0:0:1:0 halves:128:0:1:1:0 word:128:0:0:0:1 four1:512:4:0:0:0 four2:1024:4:0:0:0 five1:512:5:0:0:0 five4:2048:5:0:0:0 five6:3072:5:0:0:0; do
 IFS=: read -r name h count lo hi word <<< "$spec"
 "${arm}as" --defsym preload_words=$count --defsym cpu_low=$lo --defsym cpu_high=$hi --defsym cpu_word=$word --defsym slow_clock=0 --defsym horizon=$h "$src/guest.s" -o "fixture.o"
 "${arm}ld" -Ttext 0x08000000 fixture.o -o fixture.elf
 "${arm}objcopy" -O binary fixture.elf fixture.gba
 printf '%s ref ' "$name"
 timeout 15s python3 "$src/deadline-ref.py" "$core" fixture.gba --width | tee "$name.ref"
 timeout 15s node "$r/tools/recompiler.js" fixture.gba 100 --java-dir "gen-$name" --profile "$r/tools/profile-empty.json" --no-cartridge --cart-fetch-timing >/dev/null 2>&1
 rm fixture.gba
 timeout 40s "${compiler[@]}" -d "clazz-$name" "gen-$name/"*.java "$r/java/src/com/gba2apk/game/"*.java "$src/WidthProbe.java"
 printf '%s jvm ' "$name"
 GBA2APK_REQUIRE_DETACHED=1 timeout 15s "${j}java" -cp "clazz-$name" com.gba2apk.game.WidthProbe | tee "$name.jvm"
done
python3 - <<'PY2'
from pathlib import Path
for name in ('lo','hi','halves','word','four1','four2','five1','five4','five6'):
    r=Path(name+'.ref').read_text().split()
    j=Path(name+'.jvm').read_text().split()
    assert int(r[0],16)==int(j[0])==32
    assert int(r[2],16)==int(j[2],16)==0x7c592ab1
    assert bool(int(r[3]))==bool(int(j[5])),(r,j)
    assert int(r[4],16)-0x03001000==int(j[3])==4*int(j[4]),(r,j)
    assert r[5:]==j[6:],(r,j)
print('PASS: 9 width/deadline rows agree on queued words, promoted shifter, source cursor and audio presence')
PY2

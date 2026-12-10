#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 1 ]] || { echo "Usage: $0 TRUSTED_MGBA_0.10.5_LIBRETRO" >&2; exit 2; }
self=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(realpath "${GBA2APK_ROOT:-$self/../..}")
core=$(realpath "$1")
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}; j="${JAVA_HOME:+$JAVA_HOME/bin/}"
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT; cd "$d"
if command -v "${j}javac" >/dev/null; then compiler=("${j}javac" --release 8)
else compiler=("${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8); fi
for tag in 0 1; do
 "${arm}as" --defsym tagged=$tag "$self/guest.s" -o guest.o
 "${arm}ld" -Ttext 0x08000000 guest.o -o guest.elf
 "${arm}objcopy" -O binary guest.elf guest.gba
 timeout 15s python3 "$self/ref.py" "$core" guest.gba > "ref-$tag"
 timeout 30s node "$root/tools/recompiler.js" guest.gba 180 --java-dir "gen-$tag" --profile "$root/tools/profile-empty.json" --no-cartridge
 rm guest.gba
 timeout 40s "${compiler[@]}" -d "class-$tag" "gen-$tag/"*.java "$root"/java/src/com/gba2apk/game/*.java "$self/Probe.java"
 GBA2APK_REQUIRE_DETACHED=1 timeout 15s "${j}java" -cp "class-$tag" com.gba2apk.game.Probe > "jvm-$tag"
 "${arm}nm" guest.elf > "symbols-$tag"
 diff -u "ref-$tag" "jvm-$tag"
done
python3 - <<'PY'
from pathlib import Path
def words(p):return [int(n,16) for n in Path(p).read_text().split()]
for tag in (0,1):
    s={name:int(value,16) for value,_,name in (r.split() for r in Path(f'symbols-{tag}').read_text().splitlines())}
    assert s['pop_dest']%4==2
    expected=[0x03002004,0x721fb85a,0x28c39d67,s['pop_dest']|tag,0x03002010,
              0x721fb85a,0x28c39d67,s['pop_pc']+4,0x837154bc,0x14a6e53c,0x8ad7c63e,0x300000df]
    assert words(f'jvm-{tag}')==expected,(tag,words(f'jvm-{tag}'),expected)
print('PASS: Thumb POP PC consumes tagged/untagged halfword target, restores stack and retains flags (24 words)')
PY

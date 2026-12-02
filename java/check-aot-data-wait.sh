#!/usr/bin/env bash
# Experimental external oracle, not a release gate or default timing change.
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
arm="${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}"
if command -v "${j}javac" >/dev/null;then compiler=("${j}javac" --release 8)
else compiler=("${j}java" com.sun.tools.javac.Main -source 8 -target 8);fi
source="$root/java/tests/holdout"
[[ $# == 1 ]] || { echo 'Uso: check-aot-data-wait.sh mgba_libretro.so-de-confianza' >&2;exit 2; }
for kind in 0 1 2;do
    "${arm}as" --defsym "kind=$kind" "$source/aot-data-wait.s" -o "$d/sample.o"
    "${arm}ld" -Ttext 0x08000000 -o "$d/sample.elf" "$d/sample.o"
    "${arm}objcopy" -O binary "$d/sample.elf" "$d/sample.gba"
    python3 "$source/snapshot_mgba.py" "$1" "$d/sample.gba" >"$d/ref-$kind"
    node "$root/tools/recompiler.js" "$d/sample.gba" 48 --java-dir "$d/g-$kind" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --cart-fetch-timing
    pc=$("${arm}nm" "$d/sample.elf" | awk '$3=="timed_load"{print $1}')
    node "$source/aot-data-wait-model.js" "$d/sample.gba" "$d/g-$kind" "$pc" "$kind" > "$d/aot-$kind"
    rm "$d/sample.gba" "$d/sample.elf" "$d/sample.o"
    "${compiler[@]}" -d "$d/c-$kind" "$d/g-$kind/"*.java "$root"/java/src/com/gba2apk/game/*.java "$source/AotDataWaitProbe.java"
    "${j}java" -cp "$d/c-$kind" com.gba2apk.game.AotDataWaitProbe >"$d/java-$kind"
done
python3 - "$d" <<'PY'
import sys
from pathlib import Path
d=Path(sys.argv[1])
ref=[];jvm=[];aot=[]
for kind in range(3):
    m=[int(x,16) for x in (d/f"ref-{kind}").read_text().split()]
    j=(d/f"java-{kind}").read_text().split()
    expect=0 if kind==0 else 0x5aa53819
    assert m[1]==int(j[1],16)==expect
    ref.append(m[0]);jvm.append(int(j[0]));aot.append(int((d/f"aot-{kind}").read_text()))
print("Skipped / IWRAM / GamePak, WAITCNT=0x0014")
print("mGBA:",ref,"deltas:",[x-ref[0] for x in ref])
print("JVM fetch-only:",jvm,"deltas:",[x-jvm[0] for x in jvm])
print("Offline AOT event model deltas:",aot)
assert [x-ref[0] for x in ref]==aot,ref
assert len(set(jvm))==1,jvm
PY

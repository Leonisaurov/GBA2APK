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
for mode in 0 1;do
for wait in 0x14 0x4014;do
for kind in 0 1 2;do
    tag=$mode-$wait-$kind
    "${arm}as" --defsym "thumb_test=$mode" --defsym "wait_value_arg=$wait" --defsym "kind=$kind" "$source/aot-data-wait.s" -o "$d/sample.o"
    "${arm}ld" -Ttext 0x08000000 -o "$d/sample.elf" "$d/sample.o"
    "${arm}objcopy" -O binary "$d/sample.elf" "$d/sample.gba"
    python3 "$source/snapshot_mgba.py" "$1" "$d/sample.gba" >"$d/ref-$tag"
    node "$root/tools/recompiler.js" "$d/sample.gba" 48 --java-dir "$d/g-$tag" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --cart-fetch-timing
    pc=$("${arm}nm" "$d/sample.elf" | awk '$3=="timed_load"{print $1}')
    node "$source/aot-data-wait-model.js" "$d/sample.gba" "$d/g-$tag" "$pc" "$kind" "$mode" "$wait" > "$d/aot-$tag"
    rm "$d/sample.gba" "$d/sample.elf" "$d/sample.o"
    "${compiler[@]}" -d "$d/c-$tag" "$d/g-$tag/"*.java "$root"/java/src/com/gba2apk/game/*.java "$source/AotDataWaitProbe.java"
    "${j}java" -cp "$d/c-$tag" com.gba2apk.game.AotDataWaitProbe >"$d/java-$tag"
done
done
done
python3 - "$d" <<'PY'
import sys
from pathlib import Path
d=Path(sys.argv[1])
for mode in (0,1):
 for wait in ("0x14","0x4014"):
    ref=[];jvm=[];aot=[]
    for kind in range(3):
        tag=f"{mode}-{wait}-{kind}"
        m=[int(x,16) for x in (d/f"ref-{tag}").read_text().split()]
        j=(d/f"java-{tag}").read_text().split()
        expect=0 if kind==0 else 0x5aa53819
        assert m[1]==int(j[1],16)==expect,(mode,wait,kind)
        ref.append(m[0]);jvm.append(int(j[0]));aot.append(int((d/f"aot-{tag}").read_text()))
    dr=[x-ref[0] for x in ref];dj=[x-jvm[0] for x in jvm]
    print(f"{'Thumb' if mode else 'ARM'} WAITCNT={wait}, skipped / IWRAM / GamePak")
    print("mGBA:",ref,"deltas:",dr)
    print("JVM fetch-only:",jvm,"deltas:",dj)
    print("Offline unbuffered data contribution:",aot)
    residual=[r-j-a for r,j,a in zip(dr,dj,aot)]
    print("Residual after fetch-only and data reference:",residual)
    if wait=="0x14":
        if mode==0:
            assert residual==[0,0,0],(mode,wait,ref,jvm)
        else:
            assert dj[1]==dj[2] and dr[2]-dr[1]==aot[2]-aot[1],(mode,wait,ref,jvm)

PY

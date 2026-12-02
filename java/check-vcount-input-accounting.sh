#!/usr/bin/env bash
# Opt-in differential; reports offsets without claiming cycle fidelity.
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
arm="${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}"
if command -v "${j}javac" >/dev/null;then compiler=("${j}javac" --release 8)
else compiler=("${j}java" com.sun.tools.javac.Main -source 8 -target 8);fi
source="$root/java/tests/holdout"
[[ $# == 1 ]] || { echo 'Uso: check-vcount-input-accounting.sh mgba_libretro.so-de-confianza' >&2;exit 2; }
for warm in 0 1; do
    "${arm}as" --defsym "warm=$warm" "$source/vcount-input-seed.s" -o "$d/sample.o"
    "${arm}ld" -Ttext 0x08000000 -o "$d/sample.elf" "$d/sample.o"
    "${arm}objcopy" -O binary "$d/sample.elf" "$d/sample.gba"
    terminal=$("${arm}nm" "$d/sample.elf" | awk '$3=="terminal"{print $1}')
    for mode in default fetch;do
        timing=()
        if [[ $mode == fetch ]]; then timing=(--cart-fetch-timing);fi
        node "$root/tools/recompiler.js" "$d/sample.gba" 64 --java-dir "$d/j-$warm-$mode" \
            --no-cartridge --profile "$root/tools/profile-empty.json" "${timing[@]}"
    done
    for f in 20 21;do
        python3 "$source/snapshot_mgba.py" "$1" "$d/sample.gba" "$f" > "$d/ref-$warm-$f"
    done
    rm "$d/sample.gba" "$d/sample.o" "$d/sample.elf"
    for mode in default fetch;do
        "${compiler[@]}" -d "$d/c-$warm-$mode" "$d/j-$warm-$mode/"*.java \
            "$root"/java/src/com/gba2apk/game/*.java "$source/VcountInputProbe.java"
        for f in 20 21;do
            "${j}java" -cp "$d/c-$warm-$mode" com.gba2apk.game.VcountInputProbe "$f" "$terminal" > "$d/java-$warm-$mode-$f"
        done
    done
done
python3 - "$d" <<'PY'
import sys
from pathlib import Path
root=Path(sys.argv[1])
def row(name):
    v=[int(x,16) for x in (root/name).read_text().split()]
    assert v[0]>0 and v[1]==(-0x3ff*v[0])%2**32 and v[2]<228 and v[3]<228 and v[4:6]==[0x3f7,0x7c592ab1],v
    return v[:4]
for warm in (0,1):
    for mode in ("ref","default","fetch"):
        prefix=f"ref-{warm}" if mode=="ref" else f"java-{warm}-{mode}"
        a,b=(row(f"{prefix}-{f}") for f in (20,21))
        assert b[0]-a[0]==1,(prefix,a,b)
        print(f"{mode:7} warm={warm} F20/F21 loops={a[0]}/{b[0]}; first VCOUNT={a[2]}; key VCOUNT={a[3]}; seed contribution=0x{a[1]:08x}")
PY

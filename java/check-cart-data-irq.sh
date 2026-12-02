#!/usr/bin/env bash
# Opt-in diagnostic: exact functional checks, descriptive timing comparisons.
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
arm="${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}"
if command -v "${j}javac" >/dev/null; then compiler=("${j}javac" --release 8)
else compiler=("${j}java" com.sun.tools.javac.Main -source 8 -target 8);fi
source="$root/java/tests/holdout"
[[ $# == 1 ]] || { echo 'Uso: check-cart-data-irq.sh mgba_libretro.so-de-confianza' >&2;exit 2; }
for thumb in 0 1;do
    for wait in 0014 4014;do
        id="$thumb-$wait"
        "${arm}as" --defsym "use_thumb=$thumb" --defsym "wait_value_arg=0x$wait" "$source/cart-data-irq.s" -o "$d/sample.o"
        "${arm}ld" -Ttext 0x08000000 -o "$d/sample.elf" "$d/sample.o"
        "${arm}objcopy" -O binary "$d/sample.elf" "$d/sample.gba"
        terminal=$("${arm}nm" "$d/sample.elf" | awk '$3=="terminal"{print $1}')
        python3 "$source/snapshot_mgba.py" "$1" "$d/sample.gba" > "$d/ref-$id"
        for mode in default fetch;do
            timing=()
            if [[ $mode == fetch ]];then timing=(--cart-fetch-timing);fi
            node "$root/tools/recompiler.js" "$d/sample.gba" 90 --java-dir "$d/j-$id-$mode" \
                --profile "$root/tools/profile-empty.json" --no-cartridge "${timing[@]}"
        done
        rm "$d/sample.gba" "$d/sample.o" "$d/sample.elf"
        for mode in default fetch;do
            "${compiler[@]}" -d "$d/c-$id-$mode" "$d/j-$id-$mode/"*.java "$root"/java/src/com/gba2apk/game/*.java \
                "$source/CartDataIrqProbe.java"
            "${j}java" -cp "$d/c-$id-$mode" com.gba2apk.game.CartDataIrqProbe "$terminal" > "$d/java-$id-$mode"
        done
    done
done
python3 - "$d" <<'PY'
import sys
from pathlib import Path
d=Path(sys.argv[1])
for thumb,isa in enumerate(("ARM","Thumb")):
    for wait in ("0014","4014"):
        suffix=f"{thumb}-{wait}"
        for tag,path in (("mGBA",f"ref-{suffix}"),("default",f"java-{suffix}-default"),("fetch",f"java-{suffix}-fetch")):
            irq,flags,seen,last,final,sig,completed,total,_,_=(int(x,16) for x in (d/path).read_text().split())
            assert flags&8 and last==0x5aa57491 and total==12 and 0<=completed<=total and sig==0x7c592ab1,(tag,isa,wait)
            assert seen==(0x5aa57491 if completed else 0) or (completed==0 and seen==0x5aa57491)
            print(f"{isa:5} WAITCNT={wait} {tag:7} IRQ timer={irq}; completed@IRQ={completed}/12; final sample={final}")
PY

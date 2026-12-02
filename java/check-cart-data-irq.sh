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
        reload=0xff80
        if [[ $thumb == 1 ]];then reload=0xffc0;fi
        "${arm}as" --defsym "timer_reload=$reload" --defsym "use_thumb=$thumb" --defsym "wait_value_arg=0x$wait" "$source/cart-data-irq.s" -o "$d/sample.o"
        "${arm}ld" -Ttext 0x08000000 -o "$d/sample.elf" "$d/sample.o"
        "${arm}objcopy" -O binary "$d/sample.elf" "$d/sample.gba"
        terminal=$("${arm}nm" "$d/sample.elf" | awk '$3=="terminal"{print $1}')
        python3 "$source/snapshot_mgba.py" "$1" "$d/sample.gba" > "$d/ref-$id"
        # A profile seeds only dormant branches, not guest work. Both builds
        # consume the byte-identical ROM also run by mGBA above.
        "${arm}nm" "$d/sample.elf" | awk '$3 ~ /^seed_(three|six|nine)$/ {print $1}' | node -e '
            const fs=require("node:fs"),thumb=Number(process.argv[1]);
            const observed=fs.readFileSync(0,"utf8").trim().split(/\s+/).map(s=>parseInt(s,16)|thumb);
            if(observed.length!==3)throw Error("missing dormant boundaries");
            console.log(JSON.stringify({observed,seeds:[],relocations:[]}));
        ' "$thumb" > "$d/cut.json"
        if [[ ${GBA2APK_IRQ_DENSE:-0} == 1 ]];then
            "${arm}nm" "$d/sample.elf" | awk '$3 ~ /^seed_dense_/ {print $1}' | node -e '
                const fs=require("node:fs"),thumb=Number(process.argv[1]);
                const observed=fs.readFileSync(0,"utf8").trim().split(/\s+/).map(s=>parseInt(s,16)|thumb);
                if(observed.length!==49)throw Error("missing dense dormant boundaries");
                console.log(JSON.stringify({observed,seeds:[],relocations:[]}));
            ' "$thumb" > "$d/dense.json"
        fi
        cuts=()
        while read -r addr;do
            cuts+=("$((16#$addr | thumb))")
        done < <("${arm}nm" "$d/sample.elf" | awk '$3 ~ /^cut_/ {print $1}')
        for mode in default fetch;do
            timing=()
            if [[ $mode == fetch ]];then timing=(--cart-fetch-timing);fi
            layouts=(joined split)
            if [[ $mode == fetch ]];then
                layouts+=(auto)
                if [[ ${GBA2APK_IRQ_DENSE:-0} == 1 ]];then layouts+=(dense);fi
            fi
            for layout in "${layouts[@]}";do
                profile="$root/tools/profile-empty.json"
                if [[ $layout == split ]];then profile="$d/cut.json";fi
                if [[ $layout == dense ]];then profile="$d/dense.json";fi
                boundary=()
                if [[ $layout == auto ]];then boundary=(--irq-scalar-boundaries);fi
                node "$root/tools/recompiler.js" "$d/sample.gba" 170 --java-dir "$d/j-$id-$mode-$layout" \
                    --profile "$profile" --no-cartridge "${timing[@]}" "${boundary[@]}"
                for key in "${cuts[@]}";do
                    hex=$(printf %x "$key")
                    if [[ $layout == split ]];then grep -Fq "case 0x$hex:" "$d/j-$id-$mode-$layout"/JavaBlock*.java
                    elif [[ $layout == joined ]];then ! grep -Fq "case 0x$hex:" "$d/j-$id-$mode-$layout"/JavaBlock*.java;fi
                done
            done
        done
        rm "$d/sample.gba" "$d/sample.o" "$d/sample.elf"
        for mode in default fetch;do
            layouts=(joined split)
            if [[ $mode == fetch ]];then
                layouts+=(auto)
                if [[ ${GBA2APK_IRQ_DENSE:-0} == 1 ]];then layouts+=(dense);fi
            fi
            for layout in "${layouts[@]}";do
                "${compiler[@]}" -d "$d/c-$id-$mode-$layout" "$d/j-$id-$mode-$layout/"*.java \
                    "$root"/java/src/com/gba2apk/game/*.java "$source/CartDataIrqProbe.java"
                "${j}java" -cp "$d/c-$id-$mode-$layout" com.gba2apk.game.CartDataIrqProbe "$terminal" > "$d/java-$id-$mode-$layout"
            done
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
        rows=[("mGBA",f"ref-{suffix}")]+[(f"{mode}/{layout}",f"java-{suffix}-{mode}-{layout}")
            for mode,layout in (("default","joined"),("default","split"),("fetch","joined"),("fetch","split"),("fetch","auto"))]
        if (d/f"java-{suffix}-fetch-dense").is_file():
            rows.append(("fetch/dense",f"java-{suffix}-fetch-dense"))
        a=(d/f"java-{suffix}-fetch-joined").read_text().split()
        b=(d/f"java-{suffix}-fetch-auto").read_text().split()
        assert int(b[6],16)<int(a[6],16),f"no earlier observable IRQ in {isa}/{wait}"
        for tag,path in rows:
            words=(d/path).read_text().split()
            irq,flags,seen,last,final,sig,completed,total,_,bank=(int(x,16) for x in words[:10])
            assert bank==8,("non-cartridge guest execution",tag,isa,wait,bank)
            if tag!="mGBA":
                charge=int(words[10],16)
                if "/" in tag:
                    mode=tag.split("/")[0]
                    expected=int((d/f"java-{suffix}-{mode}-joined").read_text().split()[10],16)
                    if mode=="fetch":assert charge==expected,(isa,wait,tag,charge,expected)
            else:charge=0
            assert flags&8 and last==0x5aa57491 and total==12 and 0<=completed<=total and sig==0x7c592ab1,(tag,isa,wait)
            assert seen==(0x5aa57491 if completed else 0) or (completed==0 and seen==0x5aa57491)
            print(f"{isa:5} WAITCNT={wait} {tag:14} IRQ timer={irq}; completed@IRQ={completed}/12; final sample={final}; Java dispatch cost w/o advancing devices={charge if tag!="mGBA" else chr(45)}")
PY

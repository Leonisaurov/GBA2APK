#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
arm="${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}"
if command -v "${j}javac" >/dev/null;then compiler=("${j}javac" --release 8)
else compiler=("${j}java" com.sun.tools.javac.Main -source 8 -target 8);fi
source="$root/java/tests/holdout"
[[ $# -le 1 ]] || { echo 'Uso: check-irq-veneer-return.sh [mgba_libretro.so de confianza]' >&2;exit 2; }
for flip in 0 1;do
    "${arm}as" --defsym "flip_return=$flip" "$source/irq-veneer-return.s" -o "$d/sample.o"
    "${arm}ld" -Ttext 0x08000000 -o "$d/sample.elf" "$d/sample.o"
    "${arm}objcopy" -O binary "$d/sample.elf" "$d/sample.gba"
    node "$root/tools/recompiler.js" "$d/sample.gba" 60 --java-dir "$d/j-$flip" \
        --no-cartridge --profile "$root/tools/profile-empty.json"
    if [[ $# == 1 ]];then python3 "$source/snapshot_mgba.py" "$1" "$d/sample.gba" > "$d/ref-$flip";fi
    rm "$d/sample.gba" "$d/sample.o" "$d/sample.elf"
    "${compiler[@]}" -d "$d/c-$flip" "$d/j-$flip/"*.java "$root"/java/src/com/gba2apk/game/*.java \
        "$source/IrqVeneerReturnProbe.java"
    "${j}java" -cp "$d/c-$flip" com.gba2apk.game.IrqVeneerReturnProbe "$flip" > "$d/java-$flip.txt"
    if [[ $# == 1 ]];then diff -u "$d/ref-$flip" "$d/java-$flip.txt";fi
    if [[ $flip == 1 ]];then decision=00000028;else decision=0000007a;fi
    expected="00000000 $decision 6000003f 00000001 00000039 7c592ab1 00000072 50a579ce 00000000 50a579ce"
    diff -u <(printf '%s\n' "$expected") "$d/java-$flip.txt"
    echo "PASS guest pending IRQ, ARM→Thumb→ARM, consumed IF, SPSR and WRAM canaries: flip=$flip"
done

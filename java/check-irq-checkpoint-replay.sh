#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
arm="${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}"
if command -v "${j}javac" >/dev/null;then compiler=("${j}javac" --release 8)
else compiler=("${j}java" com.sun.tools.javac.Main -source 8 -target 8);fi
source="$root/java/tests/holdout"
[[ $# == 0 ]] || exit 2
for flip in 0 1;do
    "${arm}as" --defsym hold_return=1 --defsym "flip_return=$flip" "$source/irq-veneer-return.s" -o "$d/sample.o"
    "${arm}ld" -Ttext 0x08000000 -o "$d/sample.elf" "$d/sample.o"
    "${arm}objcopy" -O binary "$d/sample.elf" "$d/sample.gba"
    hold=$("${arm}nm" "$d/sample.elf" | awk '$3=="hold_irq"{print $1}')
    target=$("${arm}nm" "$d/sample.elf" | awk '$3=="decision"{print $1}')
    node "$root/tools/recompiler.js" "$d/sample.gba" 60 --java-dir "$d/j-$flip" \
        --no-cartridge --profile "$root/tools/profile-empty.json"
    rm "$d/sample.gba" "$d/sample.o" "$d/sample.elf"
    "${compiler[@]}" -d "$d/c-$flip" "$d/j-$flip/"*.java "$root"/java/src/com/gba2apk/game/*.java \
        "$root/java/tests/Headless.java" "$source/IrqCheckpointReplayProbe.java"
    for mode in record resume;do
        "${j}java" -cp "$d/c-$flip" com.gba2apk.game.IrqCheckpointReplayProbe "$mode" "$d/irq-$flip.state" "$hold" "$target" "$flip" > "$d/$mode"
    done
    diff -u "$d/record" "$d/resume"
    grep '^returns=' "$d/resume"
    echo "PASS fresh-JVM IRQ checkpoint, SPSR variant=$flip"
done

#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
arm="${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}"
if command -v "${j}javac" >/dev/null;then compiler=("${j}javac" --release 8)
else compiler=("${j}java" com.sun.tools.javac.Main -source 8 -target 8);fi
source="$root/java/tests/holdout"
[[ $# -le 1 ]] || { echo 'Uso: check-arm-register-shift.sh [mgba_libretro.so de confianza]' >&2;exit 2; }
"${arm}as" "$source/arm-register-shift.s" -o "$d/sample.o"
"${arm}ld" -Ttext 0x08000000 -o "$d/sample.elf" "$d/sample.o"
"${arm}objcopy" -O binary "$d/sample.elf" "$d/sample.gba"
node "$root/tools/recompiler.js" "$d/sample.gba" 60 --java-dir "$d/j" \
    --no-cartridge --profile "$root/tools/profile-empty.json"
if [[ $# == 1 ]];then python3 "$source/snapshot_mgba.py" "$1" "$d/sample.gba" > "$d/ref";fi
rm "$d/sample.gba" "$d/sample.o" "$d/sample.elf"
"${compiler[@]}" -d "$d/c" "$d/j/"*.java "$root"/java/src/com/gba2apk/game/*.java \
    "$source/ArmRegisterShiftProbe.java"
"${j}java" -cp "$d/c" com.gba2apk.game.ArmRegisterShiftProbe > "$d/java.txt"
cat "$d/java.txt"
if [[ $# == 1 ]];then diff -u "$d/ref" "$d/java.txt";fi
diff -u <(printf '%s\n' "08000218 3000001f 08000240 0000001f 00000044 7c592ab1 1000001f 00000000 7000001f 08000270") "$d/java.txt"
echo "PASS ARM register shift: predicates, NZCV, and PC operand pipeline"

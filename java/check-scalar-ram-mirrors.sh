#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
arm="${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}"
if command -v "${j}javac" >/dev/null;then compiler=("${j}javac" --release 8)
else compiler=("${j}java" com.sun.tools.javac.Main -source 8 -target 8);fi
source="$root/java/tests/holdout"
[[ $# -le 1 ]] || { echo 'Uso: check-scalar-ram-mirrors.sh [mgba_libretro.so de confianza]' >&2;exit 2; }
expected='a29180b3 a20000b3 ffffffb3 b3a29180 2468ace0 7c592ab1 97d5ace0 50a579ce 50a579ce 97d5ace0'
for row in 0x02000000:0x0203fffc:0x0207ffff 0x03000000:0x03007ffc:0x0300ffff; do
    IFS=: read -r start end mirror <<<"$row"
    for thumb in 0 1;do
        variant="$mirror-$thumb"
        "${arm}as" --defsym "first_word=$start" --defsym "last_word=$end" --defsym "mirror_end=$mirror" \
            --defsym "thumb_case=$thumb" "$source/scalar-mirror.s" -o "$d/sample.o"
        "${arm}ld" -Ttext 0x08000000 -o "$d/sample.elf" "$d/sample.o"
        "${arm}objcopy" -O binary "$d/sample.elf" "$d/sample.gba"
        terminal=$("${arm}nm" "$d/sample.elf" | awk '$3=="terminal"{print $1}')
        node "$root/tools/recompiler.js" "$d/sample.gba" 40 --java-dir "$d/java-$variant" \
            --no-cartridge --profile "$root/tools/profile-empty.json"
        if [[ $# == 1 ]];then python3 "$source/snapshot_mgba.py" "$1" "$d/sample.gba" > "$d/ref-$variant";fi
        rm "$d/sample.gba" "$d/sample.o" "$d/sample.elf"
        "${compiler[@]}" -d "$d/c-$variant" "$d/java-$variant/"*.java "$root"/java/src/com/gba2apk/game/*.java \
            "$source/ScalarMirrorProbe.java"
        "${j}java" -cp "$d/c-$variant" com.gba2apk.game.ScalarMirrorProbe "$terminal" > "$d/java-$variant.txt"
        if [[ $# == 1 ]];then diff -u "$d/ref-$variant" "$d/java-$variant.txt";fi
        diff -u <(printf '%s\n' "$expected") "$d/java-$variant.txt"
        echo "PASS odd mirrored scalar loads/stores, lanes and canaries: $mirror thumb=$thumb"
    done
done

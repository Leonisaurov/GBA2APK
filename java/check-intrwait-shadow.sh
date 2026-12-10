#!/usr/bin/env bash
# Requires the ARM GNU binutils, Node and JDK. Trusted mGBA libretro is optional.
set -Eeuo pipefail
[[ $# -le 1 ]] || { echo "Usage: $0 [trusted-mgba-libretro.so]" >&2; exit 2; }
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
source="$root/java/tests/holdout"
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
if command -v "${j}javac" >/dev/null; then compiler=("${j}javac" --release 8)
else compiler=("${j}java" com.sun.tools.javac.Main -source 8 -target 8); fi
for hardware_only in 0 1; do
    "${arm}as" --defsym "hardware_only=$hardware_only" "$source/intrwait-shadow.s" -o "$d/sample.o"
    "${arm}ld" -Ttext 0x08000000 "$d/sample.o" -o "$d/sample.elf"
    "${arm}objcopy" -O binary "$d/sample.elf" "$d/sample.gba"
    node "$root/tools/recompiler.js" "$d/sample.gba" 60 --java-dir "$d/j-$hardware_only" \
        --no-cartridge --profile "$root/tools/profile-empty.json"
    if [[ $# == 1 ]]; then
        timeout 15s python3 "$source/snapshot_mgba.py" "$1" "$d/sample.gba" >"$d/ref"
    fi
    rm "$d/sample.gba"
    "${compiler[@]}" -d "$d/c-$hardware_only" "$d/j-$hardware_only/"*.java \
        "$root/java/src/com/gba2apk/game/"*.java "$source/IntrWaitShadowProbe.java"
    timeout 15s "${j}java" -cp "$d/c-$hardware_only" com.gba2apk.game.IntrWaitShadowProbe >"$d/actual"
    if [[ $hardware_only == 0 ]]; then expected='00000001 00000000 00000000 00000046'
    else expected='00000000 00000001 00000000 00000000'; fi
    # Words: shadow/IF/IE on entry, return canary, shadow after return,
    # record signature, IF after return, unused canaries.
    diff -u <(printf '%s 00000000 7c592ab1 00000000 00000000 00000000 00000000\n' "$expected") "$d/actual"
    if [[ $# == 1 ]]; then diff -u "$d/ref" "$d/actual"; fi
    echo "PASS SWI04 distinguishes BIOS shadow from hardware IF (hardware-only=$hardware_only)"
done

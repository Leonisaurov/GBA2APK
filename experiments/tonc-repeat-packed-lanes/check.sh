#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 1 ]] || { echo "Usage: $0 trusted-mgba-libretro.so" >&2; exit 2; }
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd "$here/../.." && pwd)
ref=$(realpath -e "$1"); d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
"${arm}as" "$here/startup.s" -o "$d/test.o"
"${arm}ld" -Ttext 0x08000000 "$d/test.o" -o "$d/test.elf"
"${arm}objcopy" -O binary "$d/test.elf" "$d/test.gba"
"${arm}nm" "$d/test.elf" >"$d/symbols"
snapshot=$(timeout 8s python3 "$root/java/tests/holdout/snapshot_mgba.py" "$ref" "$d/test.gba")
[[ "$snapshot" == '03ff0000 001e3c3c 00020101 00020102 00240000 7c592ab1 621be4a1 00000000 00000000 00000000' ]]
node "$here/check-lanes.js" "$d/test.gba" "$d/symbols" "$d"
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
"${j}javac" --release 8 -d "$d/classes" "$d/NativeGnuCrtWords.java" "$here/PackedWordProbe.java"
"${j}java" -cp "$d/classes" com.gba2apk.game.PackedWordProbe

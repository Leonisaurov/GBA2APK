#!/usr/bin/env bash
set -euo pipefail
[[ $# == 2 ]] || { echo 'Usage: check.sh CLANG TRUSTED_MGBA' >&2; exit 2; }
here="$(cd "$(dirname "$0")" && pwd)"
fixture="$here/../compiler-holdout-ram-epochs"
root="$here/../.."
d="$(mktemp -d)";trap 'rm -rf "$d"' EXIT
a=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-};j=${JAVA_HOME:+$JAVA_HOME/bin/}
for spec in first:42 second:85; do
  name=${spec%:*}; mask=${spec#*:}
  "$1" --target=arm-none-eabi -mcpu=arm7tdmi -mthumb -Os -ffreestanding -fno-builtin -fno-unwind-tables \
      -DSYMBOL="code_$name" -DSECTION=\".guest_$name\" -DMASK="$mask" -c "$fixture/own.c" -o "$d/$name.o"
done
python3 "$here/variant.py" "$fixture/startup.s" "$d/boot.s"
"${a}as" --defsym replace_arm=0 --defsym disjoint=0 "$d/boot.s" -o "$d/boot.o"
# Linker's reserved .guest_arm slot can remain zero; it is not installed.
"${a}ld" -T "$fixture/banks.ld" "$d/boot.o" "$d/first.o" "$d/second.o" -o "$d/test.elf"
"${a}objcopy" -O binary "$d/test.elf" "$d/test.gba"
timeout 10 python3 "$here/ref.py" "$2" "$d/test.gba" 120
rm "$d/test.gba"
"${j}javac" --release 8 -d "$d/classes" "$root/java/src/com/gba2apk/game/TimedDma.java" "$here/HblankEpochProbe.java"
"${j}java" -cp "$d/classes" com.gba2apk.game.HblankEpochProbe

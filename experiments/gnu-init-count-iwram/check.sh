#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 1 ]] || { echo 'Usage: check.sh MGBACORE' >&2;exit 2; }
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd "$here/../.." && pwd)
prev="$root/experiments/compiler-holdout-init-order"
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
a=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
j="${JAVA_HOME:+$JAVA_HOME/bin/}java"
"${a}as" "$prev/boot.s" -o "$d/boot.o"
for n in 0 1; do
 "${a}as" --defsym "MUTATE_SLOT=$n" "$here/guest.s" -o "$d/test.o"
 "${a}ld" -T "$prev/layout.ld" "$d/boot.o" "$d/test.o" -o "$d/test.elf"
 symbol=ordinary;[[ $n == 0 ]] || symbol=replacement
 target=$((0x$("${a}nm" "$d/test.elf"|awk -v s="$symbol" '$3==s{print $1}')|1))
 "${a}objcopy" -O binary "$d/test.elf" "$d/test.gba"
 rm "$d/test.elf"
 timeout 15 python3 "$here/reference.py" "$1" "$d/test.gba" 1 "$n"
 timeout 15 node --max-old-space-size=256 "$root/tools/recompiler.js" "$d/test.gba" 125 --java-dir "$d/gen" \
   --profile "$root/tools/profile-empty.json" --no-cartridge
 rm "$d/test.gba"
 timeout 20 "$j" -Xmx256m -XX:ActiveProcessorCount=1 -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 \
   -d "$d/classes" "$d/gen/"*.java "$root"/java/src/com/gba2apk/game/*.java "$here/Probe.java"
 timeout 10 "$j" -Xmx128m -cp "$d/classes" com.gba2apk.game.Probe "$n" "$target"
 rm -rf "$d/gen" "$d/classes"
done

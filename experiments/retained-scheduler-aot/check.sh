#!/usr/bin/env bash
set -Eeuo pipefail
self=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(realpath "${GBA2APK_ROOT:-$self/../..}")
[[ $# == 1 ]] || { echo "Usage: $0 SCRATCH_DIRECTORY" >&2; exit 2; }
d=$(mktemp -d "$1/retained-scheduler.XXXXXX"); trap 'rm -rf "$d"' EXIT
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}; j="${JAVA_HOME:+$JAVA_HOME/bin/}"
if command -v "${j}javac" >/dev/null; then compiler=("${j}javac" --release 8)
else compiler=("${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8); fi
"${arm}as" "$self/guest.s" -o "$d/guest.o"
"${arm}ld" -Ttext 0x08000000 "$d/guest.o" -o "$d/guest.elf"
"${arm}objcopy" -O binary "$d/guest.elf" "$d/guest.gba"
"${arm}nm" "$d/guest.elf" > "$d/symbols"
timeout 25s node "$root/tools/recompiler.js" "$d/guest.gba" 80 --java-dir "$d/base" --profile "$root/tools/profile-empty.json" --no-cartridge
rm "$d/guest.gba"
cp -r "$d/base" "$d/private"
node "$self/weave.js" "$d/base" "$d/symbols"
node "$self/weave.js" "$d/private" "$d/symbols" --isolate
# Keep the prototype references type-checkable in the unchanged baseline;
# the baseline does not invoke this class when resolving a guest block.
sed -e 's/return JavaBlock0.runPrivate(g,key);/return 0;/' "$self/SchedulerWitness.java" > "$d/SchedulerWitness.java"
for v in base private; do
 witness="$self/SchedulerWitness.java"; [[ $v != base ]] || witness="$d/SchedulerWitness.java"
 timeout 40s "${compiler[@]}" -d "$d/cls-$v" "$d/$v/"*.java "$root/java/src/com/gba2apk/game/"*.java "$self/Probe.java" "$witness"
 for control in clean rewrite; do
   GBA2APK_REQUIRE_DETACHED=1 timeout 15s "${j}java" -cp "$d/cls-$v" com.gba2apk.game.Probe "$v" "$control" | tee "$d/$v-$control.out"
 done
done
diff -u "$d/base-clean.out" "$d/private-clean.out"
diff -u "$d/base-clean.out" "$d/base-rewrite.out"
grep -Fx 'refused: same-value slot rewrite, counter 7, no return marker' "$d/private-rewrite.out"
echo 'PASS: nonadjacent retained publication continues privately; equal-value rewrite revokes authority'

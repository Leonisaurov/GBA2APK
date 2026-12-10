#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
src=$root/java/tests/holdout
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
ref=${1:-}
"${arm}as" "$src/compact-action-cfg-driver.s" -o "$d/driver.o"
"${arm}ld" -Ttext 0x08000000 "$d/driver.o" -o "$d/driver.elf"
"${arm}objcopy" -O binary "$d/driver.elf" "$d/driver.bin"
COMPACT_ACTION_CPU_DRIVER="$d/driver.bin" node "$root/tools/tests/compact-action-lists.js" "$d/f" --cfg
fixture=$d/f/0
if [[ "$ref" ]]; then
    timeout 15s python3 "$src/snapshot_mgba.py" "$ref" "$fixture/cpu.gba" >"$d/oracle"
    diff -u "$fixture/cpu.expect" "$d/oracle"
fi
node "$root/tools/recompiler.js" "$fixture/cpu.gba" 1200 --java-dir "$d/gen" \
    --profile "$root/tools/profile-empty.json" --no-cartridge --compact-action-cfg --local-arm-dispatch
rm "$fixture/cpu.gba"
"${j}javac" --release 8 -d "$d/classes" "$d/gen/"*.java \
    "$root/java/src/com/gba2apk/game/"*.java "$src/CompactActionCpuProbe.java"
GBA2APK_REQUIRE_DETACHED=1 timeout 15s "${j}java" -cp "$d/classes" com.gba2apk.game.CompactActionCpuProbe >"$d/jvm"
diff -u "$fixture/cpu.expect" "$d/jvm"
echo "PASS original Thumb dispatch: digest of all 7 shapes × 4 selectors, without runtime cartridge"

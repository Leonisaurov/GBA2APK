#!/usr/bin/env bash
set -Eeuo pipefail
self=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(realpath "${GBA2APK_ROOT:-$self/../..}")
[[ $# == 1 || ( $# == 2 && ( $2 == --irq || $2 == --dma || $2 == --stmia ) ) ]] || { echo "Usage: $0 SCRATCH_DIRECTORY [--irq|--dma|--stmia]" >&2; exit 2; }
irq=0; dma=0; stmia=0; probe=GuardProbe
if [[ ${2:-} == --irq ]]; then irq=1; probe=GuardIrqProbe; fi
if [[ ${2:-} == --dma ]]; then dma=1; probe=GuardDmaProbe; fi
if [[ ${2:-} == --stmia ]]; then stmia=1; fi
d=$(mktemp -d "$1/retained-capability.XXXXXX"); trap 'rm -rf "$d"' EXIT
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}; j="${JAVA_HOME:+$JAVA_HOME/bin/}"
if command -v "${j}javac" >/dev/null; then compiler=("${j}javac" --release 8)
else compiler=("${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8); fi
"${arm}as" --defsym "irq_test=$irq" --defsym "dma_test=$dma" --defsym "stmia_test=$stmia" "$self/guest.s" -o "$d/guest.o"
"${arm}ld" -Ttext 0x08000000 "$d/guest.o" -o "$d/guest.elf"
"${arm}objcopy" -O binary "$d/guest.elf" "$d/guest.gba"
"${arm}nm" "$d/guest.elf" > "$d/symbols"
timeout 25s node "$root/tools/recompiler.js" "$d/guest.gba" 80 --java-dir "$d/gen" --profile "$root/tools/profile-empty.json" --no-cartridge
rm "$d/guest.gba"
node "$self/weave.js" "$d/gen" "$d/symbols" --isolate --capability
rt="$root/java/src/com/gba2apk/game"
node "$self/overlay-guard.js" "$rt/Game.java" "$d/Game.java"
sources=(); for f in "$rt/"*.java; do [[ ${f##*/} == Game.java ]] || sources+=("$f"); done
timeout 40s "${compiler[@]}" -d "$d/classes" "$d/gen/"*.java "${sources[@]}" "$d/Game.java" "$self/RetainedSchedulerGuard.java" "$self/$probe.java"
probe_args=(); if (( stmia )); then probe_args+=(--stmia); fi
for variant in 0 1 2; do
 GBA2APK_REQUIRE_DETACHED=1 timeout 15s "${j}java" -cp "$d/classes" "com.gba2apk.game.$probe" "$variant" "${probe_args[@]}"
done

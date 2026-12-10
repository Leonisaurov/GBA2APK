#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# -ge 2 ]] || { echo 'Usage: check.sh /path/to/mgba_libretro.so /path/to/libLLVM.so [...]' >&2;exit 2; }
here="$(cd "$(dirname "$0")" && pwd)"; root="$(cd "$here/../.." && pwd)"
core="$(realpath -e "$1")"; shift
d="$(mktemp -d)"; trap 'rm -rf "$d"' EXIT
a=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}; j="${JAVA_HOME:+$JAVA_HOME/bin/}"
sha256sum "$core"; "${a}as" "$here/shifts-boot.s" -o "$d/boot.o"
for ver in "$@"; do
 sha256sum "$ver"
 for isa in arm thumb;do for opt in 1 3;do
  p="$(mktemp -d "$d/case.XXXXXX")"; printf '\n%s %s O%s\n' "$ver" "$isa" "$opt"
  timeout 15 python "$root/experiments/compiler-matrix/emit-llvm.py" "$ver" "$here/shifts.ll" "$p/kernel.o" "$isa" "$opt"
  "${a}ld" -T "$root/experiments/compiler-matrix/layout.ld" "$d/boot.o" "$p/kernel.o" -o "$p/test.elf"
  "${a}objcopy" -O binary "$p/test.elf" "$p/test.gba"
  "${a}objcopy" -O binary --only-section=.text "$p/kernel.o" "$p/kernel.text"
  sha256sum "$p/kernel.text"
  timeout 15 python "$here/ref-shifts.py" "$core" "$p/test.gba"
  timeout 15 node "$root/tools/recompiler.js" "$p/test.gba" 512 --java-dir "$p/gen" --profile "$root/tools/profile-empty.json" --no-cartridge
  rm "$p/test.gba"
  timeout 25 "${j}javac" --release 8 -d "$p/classes" "$p/gen/"*.java "$root/java/src/com/gba2apk/game/"*.java "$here/ShiftProbe.java"
  timeout 10 "${j}java" -cp "$p/classes" com.gba2apk.game.ShiftProbe
 done;done
done

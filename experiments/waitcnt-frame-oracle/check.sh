#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
fixture="$repo/experiments/compiler-holdout-memmove"
: "${AGBCC:?path to agbcc compiler}" "${ARM_PREFIX:?absolute arm-none-eabi- tool prefix}" "${MGBA_CORE:?path to trusted mGBA 0.10.5 libretro core}"
w=$(mktemp -d)
trap 'rm -rf "$w"' EXIT
"$AGBCC" -O0 -mthumb-interwork "$fixture/overlap.c" -o "$w/kernel.s"
"${ARM_PREFIX}as" "$w/kernel.s" -o "$w/kernel.o"
sed 's/\*(\.boot) \*(\.text/\*(.boot) . = 0x480; *(\.text/' "$fixture/layout.ld" >"$w/relocated.ld"
for location in base relocated; do
 layout="$fixture/layout.ld"
 if [[ $location == relocated ]]; then layout="$w/relocated.ld"; fi
 for cfg in 0 0x14 0x4000 0x4014; do
  p="$w/$location-$cfg"; mkdir "$p"
  "${ARM_PREFIX}as" --defsym "BUSCFG=$cfg" "$here/boot.s" -o "$p/boot.o"
  "${ARM_PREFIX}ld" -T "$layout" "$p/boot.o" "$w/kernel.o" -o "$p/cart.elf"
  "${ARM_PREFIX}objcopy" -O binary "$p/cart.elf" "$p/cart.gba"
  if [[ $cfg == 0 ]]; then cp "$p/cart.gba" "$w/$location-baseline.gba"; fi
  python3 - "$w/$location-baseline.gba" "$p/cart.gba" "$cfg" "$("${ARM_PREFIX}nm" "$p/cart.elf" | awk '$3=="bus_config"{print $1}')" <<'PYCHECK'
import pathlib, sys
base, test = (pathlib.Path(p).read_bytes() for p in sys.argv[1:3])
cfg, address = int(sys.argv[3], 0), int(sys.argv[4], 16)
off = address - 0x08000000
assert 0 <= off <= len(test) - 4 and off % 4 == 0
assert base[off:off+4] == bytes(4)
assert test == base[:off] + cfg.to_bytes(4, "little") + base[off+4:]
PYCHECK
  echo "$location WAITCNT=$cfg"
  for frame in 1 2; do python3 "$here/measure.py" "$MGBA_CORE" "$p/cart.gba" "$frame" "$cfg"; done
  python3 "$fixture/reference.py" "$MGBA_CORE" "$p/cart.gba" 2
  node "$repo/tools/recompiler.js" "$p/cart.gba" 512 --java-dir "$p/gen" --profile "$repo/tools/profile-empty.json" --no-cartridge --audit "$p/audit.json" >"$p/compile.log"
  rm "$p/cart.gba" "$p/cart.elf"
  "${JAVAC:-javac}" --release 8 -d "$p/classes" "$p/gen/"*.java "$repo/java/src/com/gba2apk/game/"*.java "$here/Phase.java" "$fixture/MemmoveProbe.java"
  "${JAVA:-java}" -Xmx128m -cp "$p/classes" com.gba2apk.game.Phase
  "${JAVA:-java}" -Xmx128m -cp "$p/classes" com.gba2apk.game.MemmoveProbe
 done
done
# Separate stock-only negative control: start and sample Timer0 *inside*
# identical code copied to IWRAM or executed in ROM, excluding setup time.
for region in 0 1; do
 for cfg in 0 0x14 0x4000 0x4014; do
  tag="$w/control-$region-$cfg"
  "${ARM_PREFIX}as" --defsym "BUSCFG=$cfg" --defsym "IN_WRAM=$region" "$here/fetch-control.s" -o "$tag.o"
  "${ARM_PREFIX}ld" -T "$fixture/layout.ld" "$tag.o" -o "$tag.elf"
  "${ARM_PREFIX}objcopy" -O binary "$tag.elf" "$tag.gba"
  echo "control IN_WRAM=$region WAITCNT=$cfg"
  python3 "$here/measure.py" "$MGBA_CORE" "$tag.gba" 1 timer "$region" "$cfg"
 done
done

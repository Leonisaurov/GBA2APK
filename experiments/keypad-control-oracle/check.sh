#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
: "${ARM_PREFIX:?absolute arm-none-eabi- tool prefix}" "${MGBA_CORE:?trusted mGBA 0.10.5 libretro core}"
w=$(mktemp -d); trap 'rm -rf "$w"' EXIT
layout="$here/../compiler-holdout-memmove/layout.ld"
for thumb in 0 1; do for shift in 0 384; do for key in 1 2; do
  p="$w/$thumb-$shift-$key"; mkdir "$p"
  python3 "$here/fixture.py" "$thumb" "$shift" "$((key == 2))" > "$p/boot.s"
  "${ARM_PREFIX}as" "$p/boot.s" -o "$p/boot.o"
  "${ARM_PREFIX}ld" -T "$layout" "$p/boot.o" -o "$p/cart.elf"
  "${ARM_PREFIX}objcopy" -O binary "$p/cart.elf" "$p/cart.gba"
  echo "thumb=$thumb shift=$shift key=$key"
  ref=$(python3 "$here/reference.py" "$MGBA_CORE" "$p/cart.gba" "$key")
  node "$repo/tools/recompiler.js" "$p/cart.gba" 4096 --java-dir "$p/gen" --profile "$repo/tools/profile-empty.json" --no-cartridge --audit "$p/audit.json" > "$p/compile.log"
  rm "$p/cart.gba" "$p/cart.elf"
  "${JAVAC:-javac}" --release 8 -d "$p/classes" "$p/gen/"*.java "$repo/java/src/com/gba2apk/game/"*.java "$here/KeypadProbe.java"
  jvm=$("${JAVA:-java}" -XX:-UsePerfData -Xmx128m -cp "$p/classes" com.gba2apk.game.KeypadProbe "$key")
  printf 'mGBA: %s\nJava: %s\n' "$ref" "$jvm"
  python3 - "$key" "$ref" "$jvm" <<'PY_COMPARE'
import sys
key = int(sys.argv[1])
opposite = 3 ^ key
expected_flags = ("110001000101", "111001010001")
expected_ctl = [0x4000|key, 0x4000|key, 0xc000|key, 0xc000|key, 0xc003, 0xc000|key,
                0x8000|key, 0xc000|key, 0xc000|opposite, 0xc000, 0x4000, 0x4000|key]
for index, raw in enumerate(sys.argv[2:]):
    values = raw.split()
    assert values[0] == f"{0x3ff ^ key:04x}", values
    control, flags = zip(*(pair.split(":") for pair in values[1:]))
    assert [int(x, 16) for x in control] == expected_ctl, values
    assert "".join(flags) == expected_flags[index], values
PY_COMPARE
done; done; done

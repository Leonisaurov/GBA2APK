#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 1 ]] || { echo "Usage: $0 trusted-mgba-libretro.so" >&2; exit 2; }
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd "$here/../.." && pwd)
ref=$(realpath -e "$1")
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
game="$root/java/src/com/gba2apk/game"
for n in {0..5};do
    "${arm}as" --defsym "variant=$n" "$here/boundary.s" -o "$d/case.o"
    "${arm}ld" -Ttext 0x08000000 "$d/case.o" -o "$d/case.elf"
    "${arm}objcopy" -O binary "$d/case.elf" "$d/case.gba"
    timeout 10s python3 "$root/java/tests/holdout/snapshot_mgba.py" "$ref" "$d/case.gba" >"$d/ref$n"
    timeout 10s node "$root/tools/recompiler.js" "$d/case.gba" 120 --java-dir "$d/gen$n" \
        --profile "$root/tools/profile-empty.json" --no-cartridge
    rm "$d/case.gba"
    "${j}javac" --release 8 -d "$d/classes$n" "$d/gen$n/"*.java "$game/"*.java "$root/experiments/bios-copy-burst/CopyWitness.java"
    GBA2APK_REQUIRE_DETACHED=1 timeout 12s "${j}java" -cp "$d/classes$n" com.gba2apk.game.CopyWitness >"$d/java$n"
    printf 'case %s: reference %s\n        detached  %s\n' "$n" "$(cat "$d/ref$n")" "$(cat "$d/java$n")"
done
python3 - "$d" <<'PY'
from pathlib import Path
import sys
p = Path(sys.argv[1])
initial, result = 0xcafebabe, 0xb16b00b5
source = [0x13429abc + 11 * i for i in range(8)]
for n in range(6):
    reference, detached = (tuple(int(x, 16) for x in (p/f"{lane}{n}").read_text().split())
                           for lane in ("ref", "java"))
    assert reference == detached, (n, reference, detached)
    expect = ([initial, initial, source[0], source[6], source[7]]
              if n % 3 == 2 else [initial, source[0], source[1], source[7], result])
    assert reference[:5] == tuple(expect) and reference[6] == result, (n, reference)
    # Digest covers all eleven consecutive words, not just the sampled slots.
    words = ([initial, initial] + source + [result] if n % 3 == 2
             else [initial] + source + [result, result])
    checksum = 0
    for w in words:
        checksum = w ^ ((checksum >> 7) | ((checksum << 25) & 0xffffffff))
    assert reference[9] == checksum, (n, reference)
print("PASS six exact detached/mGBA boundary footprints, including first mirrored word and canaries")
PY

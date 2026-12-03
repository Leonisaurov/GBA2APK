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
python3 "$here/apply_scratch.py" "$game/Game.java" "$d/Game.java"
sources=(); for src in "$game/"*.java;do [[ "${src##*/}" == Game.java ]] || sources+=("$src");done
for n in 0 1 2 3 4 5 6 7 8 9 10 11 12 13;do
    "${arm}as" --defsym "variant=$n" "$root/experiments/bios-copy-burst/copy.s" -o "$d/case.o"
    "${arm}ld" -Ttext 0x08000000 "$d/case.o" -o "$d/case.elf"
    "${arm}objcopy" -O binary "$d/case.elf" "$d/case.gba"
    timeout 10s python3 "$root/java/tests/holdout/snapshot_mgba.py" "$ref" "$d/case.gba" >"$d/ref$n"
    timeout 10s node "$root/tools/recompiler.js" "$d/case.gba" 120 --java-dir "$d/gen$n" \
        --profile "$root/tools/profile-empty.json" --no-cartridge
    rm "$d/case.gba"
    "${j}javac" --release 8 -d "$d/classes$n" "$d/gen$n/"*.java "${sources[@]}" "$d/Game.java" "$here/BurstWitness.java" "$here/GuardWitness.java"
    for state in off on;do
        GBA2APK_REQUIRE_DETACHED=1 timeout 12s "${j}java" -cp "$d/classes$n" com.gba2apk.game.BurstWitness "$state" >"$d/$state$n"
    done
done
timeout 12s "${j}java" -cp "$d/classes0" com.gba2apk.game.GuardWitness
python3 - "$d" <<'PY'
from pathlib import Path
import sys
p=Path(sys.argv[1])
ref,off,on=([tuple(int(v,16) for v in (p/f"{lane}{n}").read_text().split()) for n in range(14)] for lane in ('ref','off','on'))
memory=lambda row:row[:6]+row[9:]
assert [n for n in range(14) if memory(off[n])!=memory(on[n])]==[9,10]
assert all(off[n][6:9]==on[n][6:9] for n in range(14))
assert [n for n in range(14) if memory(ref[n])!=memory(on[n])]==[13]
print('PASS only two forward overlap cases changed, both exact mGBA memory; registers and all unsupported cases untouched')
PY

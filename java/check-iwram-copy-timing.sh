#!/usr/bin/env bash
# Guest timer fixture, optionally checked against a trusted mGBA libretro core.
set -Eeuo pipefail
usage() { echo "Usage: $0 [--require-parity] [trusted-mgba-libretro.so]" >&2; exit 2; }
require=false
if [[ ${1:-} == --require-parity ]]; then require=true; shift; fi
[[ $# -le 1 && ( "$require" == false || $# == 1 ) ]] || usage
ref=${1:-}
[[ ! "$ref" || -f "$ref" ]] || usage
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
src="$root/java/tests/holdout"
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
if command -v "${j}javac" >/dev/null; then compiler=("${j}javac" --release 8)
else compiler=("${j}java" com.sun.tools.javac.Main -source 8 -target 8); fi
for n in 0 1 2 3; do
    "${arm}as" --defsym "variant=$n" "$src/iwram-copy-timing.s" -o "$d/sample.o"
    "${arm}ld" -Ttext 0x08000000 "$d/sample.o" -o "$d/sample.elf"
    "${arm}objcopy" -O binary "$d/sample.elf" "$d/sample.gba"
    node "$root/tools/recompiler.js" "$d/sample.gba" 160 --java-dir "$d/g$n" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt
    if [[ "$ref" ]]; then
        timeout 15s python3 "$src/snapshot_mgba.py" "$ref" "$d/sample.gba" >"$d/ref$n"
    fi
    rm "$d/sample.gba" "$d/sample.elf" "$d/sample.o"
    "${compiler[@]}" -d "$d/c$n" "$d/g$n/"*.java \
        "$root/java/src/com/gba2apk/game/"*.java "$src/IwramCopyTimingProbe.java"
    timeout 15s env GBA2APK_REQUIRE_DETACHED=1 "${j}java" -cp "$d/c$n" \
        com.gba2apk.game.IwramCopyTimingProbe >"$d/java$n"
done
python3 - "$d" "$require" <<'PY'
from pathlib import Path
import sys

d, require = Path(sys.argv[1]), sys.argv[2] == "true"

def read(prefix):
    out = []
    for n in range(4):
        fields = [int(x, 16) for x in (d / f"{prefix}{n}").read_text().split()]
        count = 1 if n in (0, 3) else 4
        value = 0xA5A5A587 if count == 1 else 0x6542E187
        expected = [value, 0x03002000+count, 0x02000600+count, 0, 0x7C592AB1, 0, 0, 0, 0]
        if fields[1:] != expected or not 0 < fields[0] < 0x10000:
            raise SystemExit(f"{prefix} variant {n}: invalid timer, copy, pointer or canary: {fields}")
        out.append(fields[0])
    # All variants use the same timer setup and entry/return sequence.
    single, repeat, unrolled, no_branch = out
    if (repeat-single) % 3 or (repeat-unrolled) % 3:
        raise SystemExit(f"{prefix}: uneven added iterations: {out}")
    # repeat-single = three additional taken iterations; repeat-unrolled =
    # three taken refills relative to NOP; single-no_branch is one untaken
    # branch relative to NOP (same footprint and same byte transfer).
    return out, ((repeat-single)//3, (repeat-unrolled)//3, single-no_branch)

java, j = read("java")
print(f"Java timer counts {java}: taken body {j[0]}, taken-minus-NOP {j[1]}, untaken-minus-NOP {j[2]}")
if (d / "ref0").exists():
    ref, m = read("ref")
    print(f"mGBA timer counts {ref}: taken body {m[0]}, taken-minus-NOP {m[1]}, untaken-minus-NOP {m[2]}")
    if require and j != m:
        raise SystemExit("ARM IWRAM copy timing differs from mGBA")
print("PASS detached copy values, final pointers, counter and untouched bytes")
PY

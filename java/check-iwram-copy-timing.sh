#!/usr/bin/env bash
# Guest timer fixture, optionally checked against a trusted mGBA libretro core.
# --timed selects the scoped AOT model; --require-parity compares timing
# differences across matched guest paths, not absolute timer counts.
set -Eeuo pipefail
usage() { echo "Usage: $0 [--timed] [--require-parity] [trusted-mgba-libretro.so]" >&2; exit 2; }
require=false; flags=()
if [[ ${1:-} == --timed ]]; then flags+=(--iwram-byte-copy-timing); shift; fi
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
for n in 0 1 2 3 4 5 6 7 8 9 10 11; do
    "${arm}as" --defsym "variant=$n" "$src/iwram-copy-timing.s" -o "$d/sample.o"
    "${arm}ld" -Ttext 0x08000000 "$d/sample.o" -o "$d/sample.elf"
    "${arm}objcopy" -O binary "$d/sample.elf" "$d/sample.gba"
    node "$root/tools/recompiler.js" "$d/sample.gba" 160 --java-dir "$d/g$n" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt "${flags[@]}"
    if (( n == 0 && ${#flags[@]} )); then
        for incompatible in --experimental-scoped-leaf --irq-timer-mmio-boundaries --irq-scalar-boundaries; do
            args=("$incompatible")
            if [[ "$incompatible" == --experimental-scoped-leaf ]]; then args+=("$d/missing-scope.json"); fi
            if node "$root/tools/recompiler.js" "$d/sample.gba" 160 --java-dir "$d/incompatible" \
                --profile "$root/tools/profile-empty.json" --no-cartridge "${flags[@]}" "${args[@]}" >"$d/error" 2>&1; then
                echo "unexpected accepted combination with $incompatible" >&2; exit 1
            fi
            grep -q -- '--iwram-byte-copy-timing es incompatible' "$d/error"
            [[ ! -d $d/incompatible ]]
        done
    fi
    if (( (n == 4 || n == 5) && ${#flags[@]} )); then
        node "$root/tools/recompiler.js" "$d/sample.gba" 160 --java-dir "$d/legacy$n" \
            --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt
    fi
    if [[ "$ref" ]]; then
        timeout 15s python3 "$src/snapshot_mgba.py" "$ref" "$d/sample.gba" >"$d/ref$n"
    fi
    rm "$d/sample.gba" "$d/sample.elf" "$d/sample.o"
    "${compiler[@]}" -d "$d/c$n" "$d/g$n/"*.java \
        "$root/java/src/com/gba2apk/game/"*.java "$src/IwramCopyTimingProbe.java"
    timeout 15s env GBA2APK_REQUIRE_DETACHED=1 "${j}java" -cp "$d/c$n" \
        com.gba2apk.game.IwramCopyTimingProbe >"$d/java$n"
    if [[ -d "$d/legacy$n" ]]; then
        if (( n == 5 )); then
            # No copy timing certificate exists for BNE.
            diff -qr "$d/legacy$n" "$d/g$n"
        else
            "${compiler[@]}" -d "$d/l$n" "$d/legacy$n/"*.java \
                "$root/java/src/com/gba2apk/game/"*.java "$src/IwramCopyTimingProbe.java"
            timeout 15s env GBA2APK_REQUIRE_DETACHED=1 "${j}java" -cp "$d/l$n" \
                com.gba2apk.game.IwramCopyTimingProbe >"$d/legacy-result$n"
            diff -u "$d/legacy-result$n" "$d/java$n"
        fi
    fi
done
python3 - "$d" "$require" <<'PY'
from pathlib import Path
import sys

d, require = Path(sys.argv[1]), sys.argv[2] == "true"

def read(prefix):
    out = []
    for n in range(12):
        fields = [int(x, 16) for x in (d / f"{prefix}{n}").read_text().split()]
        count = 0 if n in (10, 11) else 1 if n in (0, 3, 6, 9) else 4
        value = (0xA5A5A5A5, 0xA5A5A587, 0x6542E187)[min(count, 2)]
        source = 0x03002800 if n == 4 else 0x02000600
        expected = [value, 0x03002000+count, source+count, 0 if count else 0xFFFFFFFF, 0x7C592AB1, 0, 0, 0, 0]
        if fields[1:] != expected or not 0 < fields[0] < 0x10000:
            raise SystemExit(f"{prefix} variant {n}: invalid timer, copy, pointer or canary: {fields}")
        out.append(fields[0])
    # All variants use the same timer setup and entry/return sequence.
    def increments(single, repeat, unrolled, no_branch):
        if (repeat-single) % 3 or (repeat-unrolled) % 3:
            raise SystemExit(f"{prefix}: uneven added iterations: {out}")
        # repeat-single = three additional taken iterations; repeat-unrolled =
        # three taken refills relative to NOP; single-no_branch is one untaken
        # branch relative to NOP (same footprint and same byte transfer).
        return (repeat-single)//3, (repeat-unrolled)//3, single-no_branch
    return out, (increments(*out[:4]), increments(*out[6:10]), out[10]-out[11])

def report(prefix):
    ts, deltas = read(prefix)
    print(f"{prefix} timer counts AL {ts[:4]}, GE {ts[6:10]}: "
          f"(taken body, taken-minus-NOP, untaken-minus-NOP) AL {deltas[0]}, GE {deltas[1]}; "
          f"skipped GE-minus-NOP {deltas[2]}")
    return deltas

j = report("java")
if (d / "ref0").exists():
    m = report("ref")
    if require and j != m:
        raise SystemExit("ARM IWRAM copy timing differs from mGBA")
print("PASS detached copy values, final pointers, counter and untouched bytes")
PY

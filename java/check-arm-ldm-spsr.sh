#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
arm="${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}"
if command -v "${j}javac" >/dev/null;then compiler=("${j}javac" --release 8)
else compiler=("${j}java" com.sun.tools.javac.Main -source 8 -target 8);fi
source="$root/java/tests/holdout"
[[ $# -le 1 ]] || { echo 'Uso: check-arm-ldm-spsr.sh [mgba_libretro.so de confianza]' >&2;exit 2; }
gap=0
for seed in 1 0;do
    "${arm}as" --defsym "seed=$seed" "$source/arm-ldm-spsr.s" -o "$d/sample.o"
    "${arm}ld" -Ttext 0x08000000 -o "$d/sample.elf" "$d/sample.o"
    "${arm}objcopy" -O binary "$d/sample.elf" "$d/sample.gba"
    seed_pc=$("${arm}nm" "$d/sample.elf" | awk '$3=="seed_thumb"{print $1}')
    python3 - "$d" "$seed_pc" "$seed" <<'PY'
from pathlib import Path
import sys
root, site, seed = Path(sys.argv[1]), int(sys.argv[2], 16)-0x08000000, int(sys.argv[3])
image = (root/"sample.gba").read_bytes()
word = int.from_bytes(image[site:site+4], "little")
if seed:
    assert word == 0x08000279
    (root/"seedless-mask.bin").write_bytes(image[:site]+bytes(4)+image[site+4:])
else:
    assert image == (root/"seedless-mask.bin").read_bytes(), "only the unused literal may differ"
    (root/"seedless-mask.bin").unlink()
PY
    node "$root/tools/recompiler.js" "$d/sample.gba" 60 --java-dir "$d/j-$seed" \
        --no-cartridge --profile "$root/tools/profile-empty.json"
    if [[ $# == 1 ]];then python3 "$source/snapshot_mgba.py" "$1" "$d/sample.gba" > "$d/ref";fi
    rm "$d/sample.gba" "$d/sample.o" "$d/sample.elf"
    "${compiler[@]}" -d "$d/c-$seed" "$d/j-$seed/"*.java "$root"/java/src/com/gba2apk/game/*.java \
        "$source/ArmLdmSpsrProbe.java"
    expected="a5a51827 03007d00 00000066 02000c10 a000001f 7c592ab1 03007b00 02000c00 0927307a 00000008"
    if [[ $# == 1 ]];then diff -u <(printf '%s\n' "$expected") "$d/ref";fi
    if "${j}java" -cp "$d/c-$seed" com.gba2apk.game.ArmLdmSpsrProbe > "$d/java.txt" 2>"$d/java.err";then
        diff -u <(printf '%s\n' "$expected") "$d/java.txt"
        echo "PASS LDM^ SPSR, Thumb mode, IRQ and System banks, predication and writeback: seed=$seed"
    elif [[ $seed == 0 ]] && grep -Fq "PC=8000278 modo=Thumb" "$d/java.err";then
        echo "GAP LDM^: even dynamic PC source needs Thumb entry derived from SPSR"
        gap=1
    else
        cat "$d/java.err" >&2; exit 1
    fi
done
exit "$gap"

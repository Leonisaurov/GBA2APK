#!/usr/bin/env bash
# ARM GNU binutils assemble an independent program. Optional trusted mGBA
# compares the very same input; the JVM always runs after deleting it.
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
arm="${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}"
if command -v "${j}javac" >/dev/null; then compiler=("${j}javac" --release 8)
else compiler=("${j}java" com.sun.tools.javac.Main -source 8 -target 8);fi
source="$root/java/tests/holdout"
"${arm}as" "$source/mixed-ram-resource.s" -o "$d/sample.o"
"${arm}ld" -Ttext 0x08000000 -o "$d/sample.elf" "$d/sample.o"
"${arm}objcopy" -O binary "$d/sample.elf" "$d/sample.gba"
terminal=$("${arm}nm" "$d/sample.elf" | awk '$3=="terminal"{print $1}')
node "$root/tools/recompiler.js" "$d/sample.gba" 180 --java-dir "$d/java" --no-cartridge --typed-crt \
    --bios-visual --profile "$root/tools/profile-empty.json" --audit "$d/audit.json"
node - "$d/audit.json" <<'NODE'
const assert=require("node:assert/strict"),r=require(process.argv[2]);
assert.deepEqual(r.staticRamCode.transfers.map(p=>[p.mechanism,p.destination,p.bytes]),
    [["DMA3",0x02003000,32],["DMA3",0x03002000,32]]);
NODE
test -s "$d/java/NativeBiosVisual.java"
expected='5aa55aa5 0000000a 00000010 5aa55aa5 040000e0 7c592ab1 5aa55aa5 aaaaaaaa 44332211 5aa55aa5'
if [[ $# == 1 ]]; then
    python3 "$source/snapshot_mgba.py" "$1" "$d/sample.gba" > "$d/reference.txt"
    [[ "$(cat "$d/reference.txt")" == "$expected" ]]
elif [[ $# != 0 ]]; then
    echo 'Uso: check-composite-holdout.sh [mgba_libretro.so de confianza]' >&2;exit 2
fi
rm "$d/sample.gba" "$d/sample.o" "$d/sample.elf"
"${compiler[@]}" -d "$d/c" "$d/java/"*.java "$root"/java/src/com/gba2apk/game/*.java "$source/CompositeProbe.java"
"${j}java" -cp "$d/c" com.gba2apk.game.CompositeProbe "$terminal" > "$d/actual.txt"
[[ "$(cat "$d/actual.txt")" == "$expected" ]]
if [[ $# == 1 ]];then cmp "$d/actual.txt" "$d/reference.txt";echo 'PASS estado publicado y canarios idénticos a mGBA';fi
echo 'PASS ARM→Thumb en EWRAM e IWRAM, regreso ARM, DMA32/DMA16, recurso RLE y barrera de ejecución'

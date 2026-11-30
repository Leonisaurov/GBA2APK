#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# -le 1 ]] || { echo "Uso: $0 [mgba_libretro.so]" >&2;exit 2; }
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/bios-visual-fixture.js" "$d"
for f in "$d"/*.gba;do
    stem="${f%.gba}"
    node "$root/tools/recompiler.js" "$f" 180 --java-dir "$stem" \
      --profile "$root/tools/profile-empty.json" --no-cartridge --bios-visual --audit "$stem.audit.json"
    "${j}javac" --release 8 -d "$stem/classes" "$stem"/*.java \
      "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/BiosVisualProbe.java"
    read -ra e < "$stem.expect"
    "${j}java" -cp "$stem/classes" com.gba2apk.game.BiosVisualProbe "$stem.ppm" "${e[@]}"
    if [[ $# == 1 ]];then python3 "$root/tools/tests/compare_mgba.py" "$1" "$f" "$stem.ppm";fi
done
echo 'PASS LZ77/RLE, Huffman y filtros diferenciales ARM/Thumb: datos, cola, registros y guardas'

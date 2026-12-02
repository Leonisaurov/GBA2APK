#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")"/.. && pwd)
[[ $# -ge 1 && $# -le 2 ]] || { echo "Uso: $0 snek.gba [mgba_libretro.so]" >&2; exit 2; }
rom=$(realpath -e "$1")
printf '953620b49cda0fd894922574128e930efc2c86234850d0e5ef0e714a186b6140  %s\n' "$rom" | sha256sum -c -
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/recompiler.js" "$rom" 10000 --java-dir "$tmp/gen" \
    --profile "$root/tools/profile-empty.json" --typed-crt --no-cartridge
"${j}javac" --release 8 -d "$tmp/classes" "$tmp"/gen/*.java "$root"/java/src/com/gba2apk/game/*.java \
    "$root/java/tests/SnekDetachedReplay.java"
"${j}java" -cp "$tmp/classes:$tmp/gen" com.gba2apk.game.SnekDetachedReplay "$tmp"
if [[ $# == 2 ]]; then
    python3 "$root/tools/tests/compare_mgba.py" "$2" "$rom" "$tmp/snek-120.ppm" --frames 120 --rgb5
    python3 "$root/tools/tests/compare_mgba.py" "$2" "$rom" "$tmp/snek-198.ppm" --frames 199 --rgb5 --keys '120:8,130:0'
fi

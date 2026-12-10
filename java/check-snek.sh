#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
[[ $# -ge 1 && $# -le 2 ]]||{ echo "Uso: $0 snek.gba [perfil.json]";exit 2; }
rom=$(realpath -e "$1")
printf '953620b49cda0fd894922574128e930efc2c86234850d0e5ef0e714a186b6140  %s\n' "$rom" | sha256sum -c -
profile=${2:-$root/java/tests/profiles/snek.json}
tmp=$(mktemp -d);trap 'rm -rf "$tmp"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/recompiler.js" "$rom" 10000 --java-dir "$tmp/gen" --profile "$profile"
"${j}javac" --release 8 -d "$tmp/classes" "$tmp"/gen/*.java "$root"/java/src/com/gba2apk/game/*.java "$root"/java/tests/SnekGameplay.java
"${j}java" -cp "$tmp/classes" com.gba2apk.game.SnekGameplay "$rom"

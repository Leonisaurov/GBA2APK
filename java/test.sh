#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
if [[ ${1:-} == --rom ]]; then
  [[ $# -ge 3 ]] || { echo "Uso: $0 --rom archivo.gba perfil.json [frames] [cuadro.ppm]" >&2; exit 2; }
  rom=$(realpath -e "$2"); profile=$(realpath -e "$3")
  run=(--raw "${4:-12}"); if [[ $# -ge 5 ]];then run+=("$(realpath -m "$5")");fi
else
  rom="$tmp/fixture.gba"; profile="$root/tools/tests/host_profile.json"
  node "$root/java/tests/fixture.js" "$rom"
  run=(); if [[ $# -ge 1 ]];then run+=("$(realpath -m "$1")");fi
fi
node "$root/tools/recompiler.js" "$rom" "${RECOMP_BLOCKS:-6000}" --java-dir "$tmp/gen" --profile "$profile"
mkdir "$tmp/classes"
"${j}javac" --release 8 -d "$tmp/classes" "$tmp"/gen/*.java "$root"/java/src/com/gba2apk/game/*.java "$root"/java/tests/Headless.java
"${j}java" -cp "$tmp/classes" com.gba2apk.game.Headless "$rom" "${run[@]}"

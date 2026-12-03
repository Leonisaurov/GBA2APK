#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d "${1:-${TMPDIR:-/tmp}}/palette-direct.XXXXXX"); trap 'rm -rf -- "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
if command -v "${j}javac" >/dev/null; then
  compiler=("${j}javac" --release 8)
else
  compiler=("${j}java" -Xmx500m -XX:ActiveProcessorCount=2 -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8)
fi
node "$root/tools/tests/palette-buffer-copy.js" "$d"
for kind in direct getter; do
  for id in 0 1; do
    key="$kind-$id"
    node "$root/tools/recompiler.js" "$d/palette-$key.gba" 100 --java-dir "$d/g-$key" \
      --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$d/audit-$key.json"
    grep -Fq 'writeProvedColors' "$d/g-$key/NativePaletteBufferCopy.java"
    "${compiler[@]}" -d "$d/c-$key" "$d/g-$key/"*.java "$root"/java/src/com/gba2apk/game/*.java \
      "$root/java/tests/DirectPaletteBankProbe.java"
    rm -- "$d/palette-$key.gba"
    read -r -a args < "$d/palette-$key.expect"
    "${j}java" -cp "$d/c-$key" com.gba2apk.game.DirectPaletteBankProbe "${args[@]}"
  done
done

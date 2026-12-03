#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d "${1:-${TMPDIR:-/tmp}}/serializer-vector.XXXXXX"); trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
if command -v "${j}javac" >/dev/null; then
  compiler=("${j}javac" --release 8)
else
  compiler=("${j}java" -Xmx500m -XX:ActiveProcessorCount=2 -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8)
fi
node "$root/tools/tests/serializer-callback-vector.js" "$d"
for id in 0 1; do
  node "$root/tools/recompiler.js" "$d/serializer-$id.gba" 100 --java-dir "$d/g-$id" --profile "$root/tools/profile-empty.json" --no-cartridge
  grep -Fq 'case 4:R[2]=g.readProvedCartWord(R[1],' "$d/g-$id/"JavaBlock*.java
  "${compiler[@]}" -d "$d/c-$id" "$d/g-$id/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/SerializerCallbackVectorProbe.java"
  rm -- "$d/serializer-$id.gba"
  read -r -a args < "$d/serializer-$id.expect"
  "${j}java" -cp "$d/c-$id" com.gba2apk.game.SerializerCallbackVectorProbe "${args[@]}"
done

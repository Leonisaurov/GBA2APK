#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
for t in partial-crt-code-islands nullable-crt-slot; do node "$root/tools/tests/$t.js" "$d"; done
for id in 0 1; do
  node "$root/tools/recompiler.js" "$d/nullable-$id.gba" 220 --java-dir "$d/g$id" \
      --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt
  "${j}javac" --release 8 -d "$d/c$id" "$d/g$id/"*.java "$root/java/src/com/gba2apk/game/"*.java \
      "$root/java/tests/NullableCrtSlotProbe.java"
  rm "$d/nullable-$id.gba"
  read -r -a args <"$d/nullable-$id.expect"
  "${j}java" -cp "$d/c$id" com.gba2apk.game.NullableCrtSlotProbe "${args[@]}"
done
echo 'PASS nullable CRT slot initialized at copy time only, neighbors opaque, later write preserved'

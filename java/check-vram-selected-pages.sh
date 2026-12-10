#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf -- "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
for fixture in decimal-pair-copy vram-selected-pages; do node "$root/tools/tests/$fixture.js" "$d"; done
for id in 0 1; do
  for selector in 0 1; do
    a="$d/selected-page-$id-$selector"
    read -r -a args <"$a.expect"
    for mode in attached detached; do
      opts=();rom="$a.ref"
      if [[ $mode == detached ]]; then opts+=(--no-cartridge --typed-crt);rom="$a.gba";fi
      node "$root/tools/recompiler.js" "$rom" 220 --java-dir "$a-$mode" --profile "$d/selected-page-$id.profile" "${opts[@]}"
      "${j}javac" --release 8 -d "$a-$mode/classes" "$a-$mode/"*.java "$root/java/src/com/gba2apk/game/"*.java \
          "$root/java/tests/VramSelectedPagesProbe.java"
      "${j}java" -cp "$a-$mode/classes" com.gba2apk.game.VramSelectedPagesProbe "$rom" "${args[@]}" >"$a-$mode.txt"
    done
    diff -u "$a-attached.txt" "$a-detached.txt"
    for variant in rewritten route; do
      "${j}java" -cp "$a-detached/classes" com.gba2apk.game.VramSelectedPagesProbe "$a.gba" "${args[@]}" "$variant"
    done
  done
done
echo 'PASS conditional tile pages with original ARM register state and exact lengths'

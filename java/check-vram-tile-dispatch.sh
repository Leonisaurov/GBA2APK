#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
for fixture in decimal-pair-copy vram-tile-dispatch; do node "$root/tools/tests/$fixture.js" "$d"; done
for id in 0 17; do
    a="$d/wide-$id"
    read -r -a args <"$a.expect"
    for mode in attached detached; do
      opts=(--profile "$d/wide.profile");rom="$a.ref"
      if [[ $mode == detached ]]; then opts+=(--no-cartridge --typed-crt);rom="$a.gba";fi
      node "$root/tools/recompiler.js" "$rom" 300 --java-dir "$a-$mode" "${opts[@]}"
      "${j}javac" --release 8 -d "$a-$mode/classes" "$a-$mode/"*.java "$root/java/src/com/gba2apk/game/"*.java \
        "$root/java/tests/VramSelectedPagesProbe.java"
      "${j}java" -cp "$a-$mode/classes" com.gba2apk.game.VramSelectedPagesProbe "$rom" "${args[@]}" >"$a-$mode.txt"
    done
    diff -u "$a-attached.txt" "$a-detached.txt"
    test "$(grep -c '^"\\u01' "$a-detached/NativeVramTiles.java")" -eq 18
    for variant in rewritten route; do
        "${j}java" -cp "$a-detached/classes" com.gba2apk.game.VramSelectedPagesProbe "$a.gba" "${args[@]}" "$variant"
    done
done
node "$root/tools/recompiler.js" "$d/wide-limit.gba" 360 --java-dir "$d/limit" \
    --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt
"${j}javac" --release 8 -d "$d/limit/classes" "$d/limit/"*.java "$root/java/src/com/gba2apk/game/"*.java
test "$(grep -c '^"\\u01' "$d/limit/NativeVramTiles.java")" -eq 31
test "$(wc -c <"$d/limit/classes/com/gba2apk/game/NativeVramTiles\$Site0.class")" -lt 32000
echo 'PASS link dispatch and deduplication for 36 rows; 124-row Java limit fixture compiles'

#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/constructor-arrays.js" "$d"
for n in 0 1;do
    node "$root/tools/recompiler.js" "$d/init-$n.gba" 180 --java-dir "$d/g$n" \
        --profile "$root/tools/profile-empty.json" --no-cartridge
    "${j}javac" --release 8 -d "$d/c$n" "$d/g$n/"*.java "$root"/java/src/com/gba2apk/game/*.java \
        "$root/java/tests/ConstructorArraysProbe.java"
    rm "$d/init-$n.gba";read -ra expected <"$d/init-$n.expected"
    "${j}java" -cp "$d/c$n" com.gba2apk.game.ConstructorArraysProbe "${expected[@]}"
done

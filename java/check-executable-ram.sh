#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/executable-ram-startup.js" "$d"
for n in 0 1 2 3 4 5;do
    node "$root/tools/recompiler.js" "$d/ram-$n.gba" 200 --java-dir "$d/g$n" --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt
    "${j}javac" --release 8 -d "$d/c$n" "$d/g$n/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ExecutableRamStartupProbe.java"
    rm "$d/ram-$n.gba";read -r -a x < "$d/ram-$n.expect"
    "${j}java" -cp "$d/c$n" com.gba2apk.game.ExecutableRamStartupProbe "${x[@]}"
done

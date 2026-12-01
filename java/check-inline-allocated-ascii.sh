#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/inline-allocated-ascii.js" "$d"
for n in 0 1; do
    node "$root/tools/recompiler.js" "$d/inline-ascii-$n.gba" 150 --java-dir "$d/g$n"       --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$d/a$n.json"
    node -e 'if(require(process.argv[1]).coverage.typedModels.text.inlineAllocatedAsciiCopies!==1)process.exit(1)' "$d/a$n.json"
    "${j}javac" --release 8 -d "$d/c$n" "$d/g$n/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/InlineAllocatedAsciiProbe.java"
    rm "$d/inline-ascii-$n.gba";read -r -a expected < "$d/inline-ascii-$n.expect"
    "${j}java" -cp "$d/c$n" com.gba2apk.game.InlineAllocatedAsciiProbe "${expected[@]}"
done

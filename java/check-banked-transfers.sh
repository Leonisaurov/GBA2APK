#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/banked-transfer-fixture.js" "$d"
node "$root/tools/recompiler.js" "$d/bank.gba" 180 --java-dir "$d/g" --profile "$root/tools/profile-empty.json" --no-cartridge
"${j}javac" --release 8 -d "$d/c" "$d/g/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/BankTransfersProbe.java"
rm "$d/bank.gba"
"${j}java" -cp "$d/c" com.gba2apk.game.BankTransfersProbe "$d/vectors"

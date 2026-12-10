#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/java/tests/make-link-diagnostic.js" "$d/link-diagnostic.gba"
node "$root/tools/recompiler.js" "$d/link-diagnostic.gba" 160 --java-dir "$d/g" --profile "$root/tools/profile-empty.json" --no-cartridge
"${j}javac" --release 8 -d "$d/c" "$d/g/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/LinkDiagnosticProbe.java" "$root/java/tests/VirtualMultiplayerCable.java"
rm "$d/link-diagnostic.gba"
timeout 30 "${j}java" -cp "$d/c" com.gba2apk.game.LinkDiagnosticProbe

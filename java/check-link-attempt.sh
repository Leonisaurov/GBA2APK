#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
src="$root/java/src/com/gba2apk/game"
"${j}javac" --release 8 -d "$d" "$src"/{LinkConnection,LinkAttempt}.java "$root/java/tests/LinkAttemptProbe.java"
timeout 15 "${j}java" -cp "$d" com.gba2apk.game.LinkAttemptProbe

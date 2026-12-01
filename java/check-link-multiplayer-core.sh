#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d); trap 'rm -rf -- "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
"${j}javac" --release 8 -d "$d" "$root/java/src/com/gba2apk/game/MultiplayerSerial.java" "$root/java/tests/MultiplayerSerialProbe.java"
"${j}java" -cp "$d" com.gba2apk.game.MultiplayerSerialProbe

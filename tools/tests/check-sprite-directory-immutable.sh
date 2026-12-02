#!/usr/bin/env bash
set -euo pipefail
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
d=$(mktemp -d)
trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$here/sprite-layout.js" "$d"
for f in "$d"/directory-*; do
    "${j}javac" --release 8 -d "$f/classes" "$f"/*.java
    "${j}java" -cp "$f/classes" com.gba2apk.game.QueryProbe
done

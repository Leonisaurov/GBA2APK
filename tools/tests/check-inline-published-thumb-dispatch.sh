#!/usr/bin/env bash
set -euo pipefail
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
d=$(mktemp -d)
trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$here/inline-published-thumb-dispatch.js" "$d"
"${j}javac" --release 8 -d "$d/classes" "$d"/*.java
"${j}java" -cp "$d/classes" com.gba2apk.game.InlinePublishedThumbProbe

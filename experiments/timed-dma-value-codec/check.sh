#!/usr/bin/env bash
set -Eeuo pipefail
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd "$here/../.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
"${j}java" -Xmx128m -XX:ActiveProcessorCount=1 -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 \
    -d "$d" "$root/java/src/com/gba2apk/game/TimedDma.java" "$here/Codec.java" "$here/Probe.java"
"${j}java" -Xmx64m -cp "$d" com.gba2apk.game.Probe

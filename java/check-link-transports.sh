#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
tmp=$(mktemp -d); trap 'rm -rf -- "$tmp"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
game="$root/java/src/com/gba2apk/game"
"${j}javac" --release 8 -d "$tmp" "$game/LinkConnection.java" "$game/TcpLink.java" "$root/java/tests/LinkTransportProbe.java"
timeout 15 "${j}java" -cp "$tmp" com.gba2apk.game.LinkTransportProbe
if [[ -n ${ANDROID_JAR:-} ]]; then
    "${j}javac" -source 8 -target 8 -bootclasspath "$ANDROID_JAR" -classpath "$tmp" -d "$tmp" \
        "$root/java/android/com/gba2apk/game/BluetoothLink.java"
    echo 'PASS compilación Android de RFCOMM (sin ejecución en teléfonos)'
fi

#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
javac="${JAVA_HOME:+$JAVA_HOME/bin/}javac"
java="${JAVA_HOME:+$JAVA_HOME/bin/}java"
package=com/gba2apk/game
if (( $# > 1 )); then echo "Usage: $0 [android.jar]" >&2; exit 2; fi
"$javac" --release 8 -d "$work" "$root/src/$package/WiredLinkSockets.java" "$root/src/$package/UsbIpDiagnostic.java" "$root/tests/WiredLinkSocketsProbe.java" "$root/tests/UsbIpDiagnosticProbe.java"
"$java" -cp "$work" com.gba2apk.game.WiredLinkSocketsProbe
"$java" -cp "$work" com.gba2apk.game.UsbIpDiagnosticProbe
if (( $# == 1 )); then
    "$javac" --release 8 -cp "$1:$work" -d "$work" "$root/android/$package/UsbIpLink.java"
    echo "PASS USB Android wrapper compilation (no physical cable test)"
fi

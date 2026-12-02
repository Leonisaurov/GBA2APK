#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
"${j}javac" --release 8 -d "$out" tests/usb-discovery/android/{net,os}/*.java \
  tests/UsbDiscoveryProbe.java android/com/gba2apk/game/UsbIpLink.java \
  src/com/gba2apk/game/{UsbIpDiagnostic,WiredLinkSockets}.java
"${j}java" -cp "$out" com.gba2apk.game.UsbDiscoveryProbe

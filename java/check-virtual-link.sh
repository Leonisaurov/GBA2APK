#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
tmp=$(mktemp -d); trap 'rm -rf -- "$tmp"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
game="$root/java/src/com/gba2apk/game"
"${j}javac" --release 8 -d "$tmp" "$game"/{LinkConnection,LinkMailbox,MultiplayerSerial,MultiplayerSession}.java \
    "$root/java/tests"/{VirtualMultiplayerCable,VirtualMultiplayerCableProbe,FragmentedLinkMailboxProbe}.java
timeout 20 "${j}java" -cp "$tmp" com.gba2apk.game.VirtualMultiplayerCableProbe
timeout 20 "${j}java" -cp "$tmp" com.gba2apk.game.FragmentedLinkMailboxProbe

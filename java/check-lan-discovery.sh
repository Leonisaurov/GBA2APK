#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "$0")" && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
src="$root/src/com/gba2apk/game"
"${j}javac" --release 8 -d "$d" "$src"/{LanDiscoveryPolicy,LinkAttempt,LinkConnection,TcpLink,LinkMailbox,MultiplayerSerial,MultiplayerSession}.java \
  "$root/tests/LanDiscoveryPolicyProbe.java" "$root/tests/LanAdmissionProbe.java" "$root/tests/LanRoundLossProbe.java"
"${j}java" -cp "$d" com.gba2apk.game.LanDiscoveryPolicyProbe
timeout 15 "${j}java" -cp "$d" com.gba2apk.game.LanAdmissionProbe
timeout 15 "${j}java" -cp "$d" com.gba2apk.game.LanRoundLossProbe
if [[ $# -gt 0 ]]; then
  "${j}javac" --release 8 -cp "$1:$d" -d "$d" "$src/LinkConnection.java" "$src/LinkAttempt.java" "$root/android/com/gba2apk/game/LanDiscovery.java"
  echo "PASS Android SDK compile: LanDiscovery"
fi

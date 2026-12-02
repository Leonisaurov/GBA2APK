#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")"/.. && pwd)
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
"${j}javac" --release 8 -d "$d" "$root/java/experiments/com/gba2apk/game/BatterySaveOrder.java" "$root/java/experiments/com/gba2apk/game/BatteryStartupOwner.java" "$root/java/experiments/com/gba2apk/game/VerifiedBatteryCommit.java" "$root/java/tests/BatterySaveOrderProbe.java"
timeout 10 "${j}java" -cp "$d" com.gba2apk.game.BatterySaveOrderProbe

#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 4 ]] || { echo "$0 FROZEN_CLASSES FROZEN_RESOURCES PINNED_GAME_JAVA SCRATCH_DIRECTORY" >&2; exit 2; }
self=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
classes=$1; resources=$2; source=$3
d=$(mktemp -d "$4/bgx-visible-entry.XXXXXX"); trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
pkg="$classes/com/gba2apk/game"
printf '%s  %s\n' 9d94c24a33588b0adb1e27232f8060bd8275205d5a76088233c488070516cb4a "$source" \
 e1a17ddf94ef43d1716d80c49559c117beefc36ba9214ded37f094c2ed703703 "$pkg/Program.class" \
 21decbcc6f0cc5e419abd0556ff625800ae0aadafaf591882189902aeadf06ee "$pkg/Game.class" | sha256sum -c -
node "$self/../affine-visible-entry/overlay.js" "$source" "$d/Game.java"
node "$self/overlay.js" "$d/Game.java"
timeout 25s "${j}javac" --release 8 -cp "$classes" -d "$d/cls" "$d/Game.java" "$self/Probe.java"
GBA2APK_REQUIRE_DETACHED=1 timeout 15s "${j}java" -Xmx256m -cp "$d/cls:$classes:$resources" com.gba2apk.game.Probe

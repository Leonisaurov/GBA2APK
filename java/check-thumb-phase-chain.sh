#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/thumb-phase-chain.js" "$tmp"
cat >"$tmp/Game.java" <<'JAVA'
package com.gba2apk.game;

final class Game {
    int reads,lastRead;
    int rw(int p){reads++;lastRead=p;return p^0x78563412;}
}
JAVA
for dir in "$tmp"/0 "$tmp"/332; do
    read -r -a args <"$dir/expected.txt"
    "${j}javac" --release 8 -d "$dir" "$tmp/Game.java" "$dir/NativeThumbCallbacks.java" "$root/java/tests/ThumbPhaseChainProbe.java"
    "${j}java" -cp "$dir" com.gba2apk.game.ThumbPhaseChainProbe "${args[@]}"
done

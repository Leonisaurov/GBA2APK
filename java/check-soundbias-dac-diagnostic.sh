#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
[[ $# == 1 ]] || { echo "usage: $0 trusted-mGBA-libretro-0.10.5.so" >&2; exit 2; }
core=$(realpath -e -- "$1")
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
for level in 1 3 32; do for mode in 0 1 2 3; do
    base="$d/m$mode-q$level"
    node "$root/tools/tests/soundbias-dac-fixture.js" "$base.gba" "$mode" "$level"
    if ! node "$root/tools/recompiler.js" "$base.gba" 120 --java-dir "$base-src" \
        --profile "$root/tools/profile-empty.json" --no-cartridge >"$base.log" 2>&1 ||
       ! "${j}javac" --release 8 -d "$base-classes" "$base-src/"*.java \
        "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/SoundBiasDacProbe.java" >>"$base.log" 2>&1; then
        cat "$base.log" >&2; exit 1
    fi
    "${j}java" -cp "$base-classes" com.gba2apk.game.SoundBiasDacProbe "$base.pcm" "$mode"
done; done
python3 -B "$root/tools/tests/compare_soundbias_dac.py" "$core" "$d"

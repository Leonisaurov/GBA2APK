#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
[[ $# == 1 ]] || { echo "usage: $0 trusted-mGBA-libretro-0.10.5.so" >&2; exit 2; }
core=$(realpath -e -- "$1")
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
for mode in direct psg; do
    args=(); [[ $mode != psg ]] || args=(--psg)
    node "$root/tools/tests/dual-fifo-dac-fixture.js" "$d/$mode.gba" "${args[@]}"
    node "$root/tools/recompiler.js" "$d/$mode.gba" 150 --java-dir "$d/$mode-src" \
        --profile "$root/tools/profile-empty.json" --no-cartridge >"$d/$mode-build.log" 2>&1 || {
        cat "$d/$mode-build.log" >&2; exit 1;
    }
    "${j}javac" --release 8 -d "$d/$mode-classes" "$d/$mode-src/"*.java \
        "$root"/java/src/com/gba2apk/game/*.java "$root"/java/tests/{Headless,DualFifoDacReplayProbe}.java
    "${j}java" -cp "$d/$mode-classes" com.gba2apk.game.DualFifoDacReplayProbe "$d/$mode.pcm" \
        "$d/$mode.checkpoint" "$d/$mode.tail"
    "${j}java" -cp "$d/$mode-classes" com.gba2apk.game.DualFifoDacReplayProbe "$d/$mode.resume" \
        "$d/$mode.checkpoint"
    cmp "$d/$mode.tail" "$d/$mode.resume"
    echo "PASS $mode cold/new-JVM resume: identical signed PCM, including pre-drain F8 queue"
done
python3 -B "$root/tools/tests/compare_dual_fifo_dac.py" "$core" "$d"

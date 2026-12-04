#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# -le 1 ]] || { echo "Uso: $0 [mgba_libretro.so]" >&2; exit 2; }
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
javac=("${j}javac" --release 8)
if ! command -v "${j}javac" >/dev/null; then
    javac=("${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8)
fi
node "$root/tools/tests/direct-sound-gain-fixture.js" "$d"
mkdir "$d/host"
# Compile shared Java runtime once; each fixture still emits its own Program.
first=$(find "$d" -maxdepth 1 -name 'mixed-a-both-full.gba')
for f in "$first" "$d"/*.gba; do
    stem="${f%.gba}"
    [[ -d "$stem/classes" ]] && continue
    mkdir -p "$stem/classes"
    node "$root/tools/recompiler.js" "$f" 180 --java-dir "$stem" \
      --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$stem.audit.json"
    if [[ "$f" == "$first" ]]; then
        "${javac[@]}" -d "$d/host" "$stem"/*.java \
          "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/DirectSoundPcmProbe.java"
    fi
    "${javac[@]}" -cp "$d/host" -d "$stem/classes" "$stem"/*.java
    rate=4096; [[ $(basename "$stem") != mixed-* ]] || rate=32768
    "${j}java" -cp "$stem/classes:$d/host" com.gba2apk.game.DirectSoundPcmProbe "$stem.pcm" "$rate"
done
python3 "$root/tools/tests/compare_direct_sound_gain.py" "$d" "$@"

#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# -le 1 ]] || { echo "Uso: $0 [mgba_libretro.so]" >&2;exit 2; }
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/psg-square-fixture.js" "$d"
for f in "$d"/*.gba;do
    stem="${f%.gba}"
    node "$root/tools/recompiler.js" "$f" 180 --java-dir "$stem" \
      --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$stem.audit.json"
    "${j}javac" --release 8 -d "$stem/classes" "$stem"/*.java \
      "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/PsgSquareProbe.java"
    # The JVM takes only the generated classes. mGBA loads the original only as reference.
    channel=2
    case "$stem" in */psg-[56]) channel=1;; */psg-[789]) channel=8;; */psg-1[012]) channel=4;; esac
    "${j}java" -cp "$stem/classes" com.gba2apk.game.PsgSquareProbe "$stem.pcm" "$channel"
done
python3 "$root/tools/tests/compare_psg_mgba.py" "$d" "$@"

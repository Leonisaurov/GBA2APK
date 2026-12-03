#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=${1:-$(cd "$here/../.." && pwd)}
opt=${2:-"$root/experiments/zig-bg-options-field-grant"}
d=$(mktemp -d); trap 'rm -rf -- "$d"' EXIT
j=${JAVA_HOME:+$JAVA_HOME/bin/}
mkdir "$d/java"; cp -R "$root/tools" "$d/"; cp -R "$root/java/src" "$d/java/"
cp "$here/"{dimensions.js,fixture.js} "$opt/bg-hook.js" "$d/tools/"
python3 "$opt/bg-stage.py" "$d"
python3 "$here/dims-stage.py" "$d"
for trial in 0 1; do
  p=$(node "$d/tools/fixture.js" "$d/input.gba" "$trial")
  timeout 20 node "$d/tools/recompiler.js" "$d/input.gba" 48 --profile "$root/tools/profile-empty.json" --no-cartridge --experimental-bg-option-fields "$p" --experimental-map-dimensions --java-dir "$d/gen"
  rm "$d/input.gba"
  timeout 30 "${j}javac" --release 8 -d "$d/classes" "$d/gen/"*.java "$d/java/src/com/gba2apk/game/"*.java "$here/DimsProbe.java"
  timeout 10 "${j}java" -cp "$d/classes" com.gba2apk.game.DimsProbe "$trial"
  rm -r "$d/gen" "$d/classes"
done

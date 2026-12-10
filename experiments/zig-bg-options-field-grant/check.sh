#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=${1:-$(cd "$here/../.." && pwd)}
d=$(mktemp -d); trap 'rm -rf -- "$d"' EXIT
j=${JAVA_HOME:+$JAVA_HOME/bin/}
mkdir "$d/java"; cp -R "$root/tools" "$d/"; cp -R "$root/java/src" "$d/java/"
cp "$here/"{bg-hook.js,fixture.js} "$d/tools/"
python3 "$here/bg-stage.py" "$d"
for variant in 0 1; do
  candidate=$(node "$d/tools/fixture.js" "$d/input.gba" "$variant")
  timeout 20 node "$d/tools/recompiler.js" "$d/input.gba" 32 --profile "$root/tools/profile-empty.json" --no-cartridge --experimental-bg-option-fields "$candidate" --java-dir "$d/gen"
  rm "$d/input.gba"
  timeout 30 "${j}javac" --release 8 -d "$d/classes" "$d/gen/"*.java "$d/java/src/com/gba2apk/game/"*.java "$here/BgProbe.java"
  timeout 10 "${j}java" -cp "$d/classes" com.gba2apk.game.BgProbe "$variant"
  rm -r "$d/gen" "$d/classes"
done

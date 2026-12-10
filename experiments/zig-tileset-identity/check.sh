#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=${1:-$(cd "$here/../.." && pwd)}
opt=${2:-"$root/experiments/zig-bg-options-field-grant"}
dim=${3:-"$root/experiments/zig-map-dimensions-grant"}
d=$(mktemp -d); trap 'rm -rf -- "$d"' EXIT
j=${JAVA_HOME:+$JAVA_HOME/bin/}
mkdir "$d/java"; cp -R "$root/tools" "$d/"; cp -R "$root/java/src" "$d/java/"
cp "$here/"{identity.js,fixture.js} "$opt/bg-hook.js" "$dim/dimensions.js" "$d/tools/"
python3 "$opt/bg-stage.py" "$d"
python3 "$dim/dims-stage.py" "$d"
python3 "$here/identity-stage.py" "$d"
p=$(node "$d/tools/fixture.js" "$d/input.gba" 0)
printf '{"seeds":[134218241],"relocations":[]}' > "$d/profile.json"
timeout 20 node "$d/tools/recompiler.js" "$d/input.gba" 64 --profile "$d/profile.json" --no-cartridge --experimental-bg-option-fields "$p" --experimental-map-dimensions --experimental-tileset-identity --java-dir "$d/gen"
rm "$d/input.gba"
timeout 30 "${j}javac" --release 8 -d "$d/classes" "$d/gen/"*.java "$d/java/src/com/gba2apk/game/"*.java "$here/IdentityProbe.java"
timeout 10 "${j}java" -cp "$d/classes" com.gba2apk.game.IdentityProbe

#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=${1:-$(cd "$here/../.." && pwd)}
j=${JAVA_HOME:+$JAVA_HOME/bin/}
d=$(mktemp -d); trap 'rm -rf -- "$d"' EXIT
mkdir -p "$d/java"
cp -R "$root/tools" "$d/"
cp -R "$root/java/src" "$d/java/"
cp "$here/obj-live-hook.js" "$d/tools/"
sed 's@../../tools/arm@./arm@' "$here/inspect.js" > "$d/tools/obj-inspect.js"
python3 "$here/stage.py" "$d"
for trial in 1 2; do
  if [[ $trial == 1 ]]; then own=0x140 src=0x600 seed=73; else own=0x242 src=0x4d8 seed=91; fi
  node "$here/fixture.js" "$d/input.gba" "$own" "$src" "$seed"
  printf '{"seeds":[%u],"relocations":[]}' "$((0x08000000+own+0x21))" > "$d/profile.json"
  timeout 20 node "$d/tools/recompiler.js" "$d/input.gba" 32 --profile "$d/profile.json" --no-cartridge --experimental-structural-obj "$((0x08000000+own+2))" --java-dir "$d/gen"
  rm "$d/input.gba"
  timeout 30 "${j}javac" --release 8 -d "$d/classes" "$d/gen/"*.java "$d/java/src/com/gba2apk/game/"*.java "$here/Probe.java"
  timeout 10 "${j}java" -cp "$d/classes" com.gba2apk.game.Probe "$own" "$src" "$seed"
  rm -r "$d/gen" "$d/classes"
done

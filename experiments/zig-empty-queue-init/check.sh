#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=${1:-$(cd "$here/../.." && pwd)}
d=$(mktemp -d); trap 'rm -rf -- "$d"' EXIT
j=${JAVA_HOME:+$JAVA_HOME/bin/}
mkdir -p "$d/java"
cp -R "$root/tools" "$d/"
cp -R "$root/java/src" "$d/java/"
cp "$here/"{fixture.js,queue-hook.js,admit-check.js} "$d/tools/"
python3 "$here/stage.py" "$d" "$root"
if [[ ${2:-} == --cold ]]; then
  rom=${3:?pass a local author image path}
  timeout 20 node "$d/tools/recompiler.js" "$rom" 96 --profile "$root/tools/profile-empty.json" --no-cartridge --experimental-typed-queue-init 0x0800012a --java-dir "$d/gen"
  timeout 30 "${j}javac" --release 8 -d "$d/classes" "$d/gen/"*.java "$d/java/src/com/gba2apk/game/"*.java "$here/Cold.java"
  timeout 10 "${j}java" -cp "$d/classes" com.gba2apk.game.Cold
  exit
fi
node "$d/tools/admit-check.js"
for shift in 0 32; do
  node "$d/tools/fixture.js" "$d/synthetic.gba" "$shift"
  timeout 20 node "$d/tools/recompiler.js" "$d/synthetic.gba" 64 --profile "$root/tools/profile-empty.json" --no-cartridge --experimental-typed-queue-init "$((0x08000140+shift))" --java-dir "$d/gen"
  rm "$d/synthetic.gba"
  timeout 30 "${j}javac" --release 8 -d "$d/classes" "$d/gen/"*.java "$d/java/src/com/gba2apk/game/"*.java "$here/QueueProbe.java"
  timeout 10 "${j}java" -cp "$d/classes" com.gba2apk.game.QueueProbe "$shift"
  rm -r "$d/gen" "$d/classes"
done

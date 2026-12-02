#!/usr/bin/env bash
set -euo pipefail
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd -- "$here/../.." && pwd)
d=$(mktemp -d)
trap 'rm -rf "$d"' EXIT
node "$here/layout.test.js"
for fixture in 0 1; do
  stem="$d/$fixture";mkdir -p "$stem"
  node "$here/fixture.js" "$stem/preset.gba" "$fixture" consumer
  node "$root/tools/recompiler.js" "$stem/preset.gba" 180 --java-dir "$stem/out" \
    --profile "$root/tools/profile-empty.json"
  "${JAVA_HOME:+$JAVA_HOME/bin/}javac" --release 8 -d "$stem/classes" "$stem"/out/*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$here/InstancePresetProbe.java"
  if [[ "$fixture" == 0 ]]; then object=0x02000140;entry=0x080000d8;else object=0x02000294;entry=0x080000f0;fi
  "${JAVA_HOME:+$JAVA_HOME/bin/}java" -cp "$stem/classes" com.gba2apk.game.InstancePresetProbe "$stem/preset.gba" "$object" "$entry"
done

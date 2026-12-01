#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/tagged-slice-descriptors.js" "$d" --tiles
node "$root/tools/tests/tagged-slice-descriptors.js" "$d" --tiles --extended
for i in packed-slice-0 packed-slice-1 extended-slice-0 extended-slice-1;do
  node "$root/tools/recompiler.js" "$d/$i.gba" 90 --java-dir "$d/$i" \
    --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$d/$i.json"
  node -e 'if(require(process.argv[1]).coverage.typedModels.text.guardedPackedTileSlices!==(process.argv[2].startsWith("extended")?2:1))process.exit(1)' "$d/$i.json" "$i"
  "${j}javac" --release 8 -d "$d/$i/classes" "$d/$i/"*.java \
      "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/PackedSliceTilesProbe.java"
  rm "$d/$i.gba"
  read -ra expected <"$d/$i.expected"
  "${j}java" -cp "$d/$i/classes" com.gba2apk.game.PackedSliceTilesProbe "${expected[@]}"
done

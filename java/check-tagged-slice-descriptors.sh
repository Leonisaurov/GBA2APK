#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/tagged-slice-descriptors.js" "$d"
for i in 0 1;do
  node "$root/tools/recompiler.js" "$d/tagged-slice-$i.gba" 90 --java-dir "$d/$i" \
    --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$d/$i.json"
  node -e 'if(require(process.argv[1]).coverage.typedModels.text.taggedSliceDescriptors!==1)process.exit(1)' "$d/$i.json"
  "${j}javac" --release 8 -d "$d/$i/classes" "$d/$i/"*.java \
      "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/TaggedSliceDescriptorsProbe.java"
  rm "$d/tagged-slice-$i.gba"
  read -ra expected <"$d/tagged-slice-$i.expected"
  "${j}java" -cp "$d/$i/classes" com.gba2apk.game.TaggedSliceDescriptorsProbe "${expected[@]}"
done

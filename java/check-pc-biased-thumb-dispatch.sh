#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
d=$(mktemp -d)
trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/pc-biased-thumb-dispatch.js" "$d"
for n in 0 1;do
  stem="$d/pc-biased-$n"
  read -ra e <"$stem.expect"
  for variant in ref detached;do
    opts=(--profile "$stem.profile.json")
    if [[ $variant = detached ]];then opts=(--profile "$root/tools/profile-empty.json" --no-cartridge);fi
    node "$root/tools/recompiler.js" "$stem.gba" 100 --java-dir "$stem/$variant" "${opts[@]}"
    "${j}javac" --release 8 -d "$stem/$variant/classes" "$stem/$variant/"*.java \
      "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/PcBiasedThumbDispatchProbe.java"
    args=("${e[@]}")
    if [[ $variant = ref ]];then args=(--reference "$stem.gba" "${args[@]}");fi
    "${j}java" -cp "$stem/$variant/classes" com.gba2apk.game.PcBiasedThumbDispatchProbe "${args[@]}" >"$stem.$variant"
  done
  diff -u "$stem.ref" "$stem.detached"
  echo "PASS detached matches the ROM-backed PC, CPSR and registers for every slot in fixture $n"
done

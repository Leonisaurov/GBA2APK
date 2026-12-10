#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
d=$(mktemp -d)
trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/outlined-arm-dispatch.js" "$d"
for n in 0 1;do
  stem="$d/outlined-$n"
  read -ra e <"$stem.args"
  for variant in ref detached;do
    opts=(--profile "$root/tools/profile-empty.json")
    if [[ $variant = detached ]];then opts=(--profile "$root/tools/profile-empty.json" --no-cartridge --local-arm-dispatch);fi
    node "$root/tools/recompiler.js" "$stem.gba" 100 --java-dir "$stem/$variant" "${opts[@]}"
    "${j}javac" --release 8 -d "$stem/$variant/classes" "$stem/$variant/"*.java \
      "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/OutlinedArmDispatchProbe.java"
    args=("${e[@]}")
    if [[ $variant = ref ]];then args=(--reference "$stem.gba" "${args[@]}");fi
    "${j}java" -cp "$stem/$variant/classes" com.gba2apk.game.OutlinedArmDispatchProbe "${args[@]}" >"$stem.$variant"
  done
  diff -u "$stem.ref" "$stem.detached"
  echo "PASS detached matches the ROM-backed PC, CPSR and registers for every witnessed ARM slot in fixture $n"
done

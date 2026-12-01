#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf -- "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/computed-thumb-register-targets.js" "$d"
for n in 0 1 2; do
    read -r branch target marker stop <"$d/target-$n.expect"
    for kind in target unknown; do
        node "$root/tools/recompiler.js" "$d/$kind-$n.gba" 64 --java-dir "$d/g-$kind-$n" \
            --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$d/$kind-$n.json"
        node - "$d/$kind-$n.json" "$kind" "$branch" "$target" <<'JS'
const [, , file,kind,branch,target]=process.argv;
const found=require(file).computedThumbTargets.examples.filter(x=>x.site===Number(branch));
if(kind==="target"?found.length!==1||found[0].target!==Number(target):found.length!==0)
    throw Error("invalid computed transfer evidence");
JS
    done
    "${j}javac" --release 8 -d "$d/c$n" "$d/g-target-$n/"*.java \
        "$root/java/src/com/gba2apk/game/"*.java "$root/java/tests/ComputedThumbRegisterProbe.java"
    rm "$d/target-$n.gba"
    "${j}java" -cp "$d/c$n" com.gba2apk.game.ComputedThumbRegisterProbe "$target" "$marker" "$stop"
    echo "PASS computed Thumb register transfer $n without ROM; unknown alias rejected"
done

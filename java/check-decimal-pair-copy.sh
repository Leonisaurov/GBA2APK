#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/decimal-pair-copy.js" "$d"
mkdir "$d/bundle"
bash "$root/factory/stage-compiler.sh" "$d/bundle"
node "$root/factory/tests/shim-parity.js" "$d/bundle" "$d" "$d/parity" --discard-verified-node
for id in 0 1 reject; do
    node "$root/tools/recompiler.js" "$d/decimal-$id.gba" 200 --java-dir "$d/g-$id" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt --audit "$d/$id.json"
    if [[ $id == reject ]];then count=0;else count=1;fi
    node -e 'const a=require(process.argv[1]);if(a.coverage.typedModels.startupAndMemory.decimalPairCopies!==Number(process.argv[2]))process.exit(1)' "$d/$id.json" "$count"
    "${j}javac" --release 8 -d "$d/c-$id" "$d/g-$id/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/DecimalPairCopyProbe.java"
    rm "$d/decimal-$id.gba";read -r -a expect <"$d/decimal-$id.expect"
    "${j}java" -cp "$d/c-$id" com.gba2apk.game.DecimalPairCopyProbe "${expect[@]}"
done

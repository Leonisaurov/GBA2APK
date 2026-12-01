#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/normal-gamepak-probe.js" "$d"
for id in 0 1 reject; do
    node "$root/tools/recompiler.js" "$d/normal-cart-$id.gba" 240 --java-dir "$d/g$id"         --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt --audit "$d/a$id.json"
    if [[ $id == reject ]];then n=0;else n=1;fi
    node -e 'const a=require(process.argv[1]);if(a.coverage.typedModels.startupAndMemory.immutableGamePakProbes!==Number(process.argv[2]))process.exit(1)'         "$d/a$id.json" "$n"
    "${j}javac" --release 8 -d "$d/c$id" "$d/g$id/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/NormalGamePakProbe.java"
    rm "$d/normal-cart-$id.gba"; read -r -a expect <"$d/normal-cart-$id.expect"
    "${j}java" -cp "$d/c$id" com.gba2apk.game.NormalGamePakProbe "${expect[@]}"
done

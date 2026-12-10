#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/dma-arm-stm-fixture.js" "$d"
for n in 0 1 2 3 4 5 6 7;do
    node "$root/tools/recompiler.js" "$d/stm-$n.gba" 160 --java-dir "$d/g$n" --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt --audit "$d/a$n.json"
    node -e 'const t=require(process.argv[1]).staticRamCode.transfers;if(t.length!==1||t[0].mechanism!=="DMA3"||t[0].argumentsFrom!==(Number(process.argv[2])<2?"arm-stm-literals":Number(process.argv[2])<6?"arm-str-slice":"arm-strh-slice"))process.exit(1)' "$d/a$n.json" "$n"
    "${j}javac" --release 8 -d "$d/c$n" "$d/g$n/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/DmaArmStmProbe.java"
    rm "$d/stm-$n.gba";read -r -a x < "$d/stm-$n.expect"
    "${j}java" -cp "$d/c$n" com.gba2apk.game.DmaArmStmProbe "${x[@]}"
done

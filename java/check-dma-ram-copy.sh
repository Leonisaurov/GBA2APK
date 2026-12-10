#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/dma-ram-copy.js" "$d"
for n in 0 1 2 3 4 5 6 7 8 9 10 11;do
    node "$root/tools/recompiler.js" "$d/dma-ram-$n.gba" 180 --java-dir "$d/g$n" --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt --audit "$d/a$n.json"
    node - "$d/a$n.json" "$n" <<'JS'
const a=require(process.argv[2]).staticRamCode.transfers.filter(p=>p.mechanism==="DMA3");
const how=Number(process.argv[3])>=10?"constant-slice":"literal";
if(a.length!==1||a[0].argumentsFrom!==how)throw Error("DMA3 source/destination proof was not emitted");
JS
    "${j}javac" --release 8 -d "$d/c$n" "$d/g$n/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root"/java/tests/{DmaRamCopyProbe,Headless}.java
    rm "$d/dma-ram-$n.gba";read -r -a x < "$d/dma-ram-$n.expect"
    if [[ "$n" == 0 || "$n" == 7 ]];then
        "${j}java" -cp "$d/c$n" com.gba2apk.game.DmaRamCopyProbe "${x[@]}" "$d/state" write
        "${j}java" -cp "$d/c$n" com.gba2apk.game.DmaRamCopyProbe "${x[@]}" "$d/state" resume
    elif (( n == 8 || n == 9 ));then
        "${j}java" -cp "$d/c$n" com.gba2apk.game.DmaRamCopyProbe "${x[@]}" reinstall
    else
        "${j}java" -cp "$d/c$n" com.gba2apk.game.DmaRamCopyProbe "${x[@]}"
    fi
done

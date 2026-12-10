#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/late-ram-copy.js" "$d"
for n in 0 1 2 3 4 5 6 7 8 9 10 11;do
    node "$root/tools/recompiler.js" "$d/late-ram-$n.gba" 180 --java-dir "$d/g$n" --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt --audit "$d/a$n.json"
    read -r -a x < "$d/late-ram-$n.expect"
    node - "$d/a$n.json" "${x[0]}" "${x[2]}" <<'JS'
const t=require(process.argv[2]).staticRamCode.transfers;
if(t.length!==1||t[0].argumentsFrom!==process.argv[4]||t[0].destination!==Number(process.argv[3])||
   t[0].entries.length!==1||t[0].entries[0].isa!=="Thumb"||
   t[0].entries[0].address!==t[0].destination)throw Error("wrong static RAM proof");
JS
    "${j}javac" --release 8 -d "$d/c$n" "$d/g$n/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/LateRamCopyProbe.java"
    rm "$d/late-ram-$n.gba";read -r -a x < "$d/late-ram-$n.expect"
    "${j}java" -cp "$d/c$n" com.gba2apk.game.LateRamCopyProbe "${x[0]}" "${x[1]}"
done
node "$root/tools/tests/ram-copy-diamond.js" "$d"
for n in 0 1 2 3;do
    node "$root/tools/recompiler.js" "$d/ram-diamond-$n.gba" 180 --java-dir "$d/diamond-g$n" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt --audit "$d/diamond-a$n.json"
    node - "$d/diamond-a$n.json" <<'JS'
const t=require(process.argv[2]).staticRamCode.transfers;
if(t.length!==2||t[0].copySite!==t[1].copySite||t.some(x=>x.argumentsFrom!=="branch-alternatives"))
    throw Error("wrong common-copy proof");
JS
    "${j}javac" --release 8 -d "$d/diamond-c$n" "$d/diamond-g$n/"*.java "$root"/java/src/com/gba2apk/game/*.java \
        "$root/java/tests/RamCopyDiamondProbe.java"
    rm "$d/ram-diamond-$n.gba";read -r -a x < "$d/ram-diamond-$n.expect"
    "${j}java" -cp "$d/diamond-c$n" com.gba2apk.game.RamCopyDiamondProbe "${x[@]}"
done

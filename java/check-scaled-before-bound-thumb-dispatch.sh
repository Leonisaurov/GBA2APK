#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
if command -v "${j}javac" >/dev/null;then compiler=("${j}javac" --release 8)
else compiler=("${j}java" com.sun.tools.javac.Main -source 8 -target 8);fi
node "$root/tools/tests/scaled-before-bound-thumb-dispatch.js" "$d"
for id in 0 1;do
    rom="$d/scaled-absolute-$id.gba"
    read -r -a bits <"$d/scaled-absolute-$id.expect"
    for mode in attached detached;do
        opts=();profile="$d/scaled-absolute-$id.profile.json"
        if [[ $mode == detached ]];then opts+=(--no-cartridge);profile="$root/tools/profile-empty.json";fi
        node "$root/tools/recompiler.js" "$rom" 80 --java-dir "$d/g-$id-$mode" --profile "$profile" "${opts[@]}" --audit "$d/audit-$id-$mode.json"
        if [[ $mode == detached ]];then
            node - "$d/audit-$id-$mode.json" "$id" <<'NODE'
const assert=require("node:assert/strict"),report=require(process.argv[2]);
const original=process.argv[3]==="1", n=original?9:7;
const families=report.thumbTables.families;
assert.deepEqual(families[original?"scaled-original-bound-absolute-word":"scaled-shifted-bound-absolute-word"],
  {sites:1,tableSlots:n,uniqueTargets:n,emittedTargets:n});
assert.equal(families["bounded-absolute-word"],undefined);
NODE
            rm "$rom"
        fi
        "${compiler[@]}" -d "$d/c-$id-$mode" "$d/g-$id-$mode/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/IndexedAbsoluteThumbDispatchProbe.java"
        "${j}java" -cp "$d/c-$id-$mode" com.gba2apk.game.IndexedAbsoluteThumbDispatchProbe "$rom" "${bits[@]}" >"$d/$id-$mode.txt"
    done
    diff -u "$d/$id-attached.txt" "$d/$id-detached.txt"
    echo "PASS $id scaled-before-bound MOV PC, complete selector/fallback and no-ROM guards"
done

#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
java=${JAVA:-java}
if [[ -n "${JAVAC:-}" ]]; then compiler=("$JAVAC")
elif command -v javac >/dev/null; then compiler=(javac -J-Xmx384m)
else compiler=("$java" -Xmx384m -m jdk.compiler/com.sun.tools.javac.Main)
fi
node "$here/../compiler-switch-holdout/arm-bounded-proof.js" "$work"
for mode in 0 1 2 3; do
    out="$work/out$mode"
    node "$root/tools/recompiler.js" "$work/arm-switch-$mode.gba" 400 --java-dir "$out" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --arm-bounded-switch
    rm "$work/arm-switch-$mode.gba"
    if (( mode < 2 )); then
        grep -Fq 'g.readProvedCartByte(' "$out/JavaBlock0.java"
    else
        grep -Fq 'g.readProvedCartWord(' "$out/JavaBlock0.java"
    fi
    # Two tiny synthetic build-time resources challenge overlay precedence;
    # never add them to Program generation or change the recompiled blocks.
    node - "$out/Program.java" <<'JS'
const assert=require('node:assert/strict'),fs=require('node:fs'),p=process.argv[2];
let s=fs.readFileSync(p,'utf8');
const oldByte='static int stringResourceByte(int address){return -1;}';
const oldWord='static int scopedStringWord(Game g,int address){return -1;}';
assert.ok(s.includes(oldByte)&&s.includes(oldWord));
s=s.replace(oldByte,'static int stringResourceByte(int address){return address==0x08000400?66:-1;}')
 .replace(oldWord,'static int scopedStringWord(Game g,int address){return address!=0x08000400?-1:g.R[12]==17?0x10203040:g.R[12]==18?0x87654321:-1;}');
fs.writeFileSync(p,s);
JS
    "${compiler[@]}" -source 8 -target 8 -d "$work/classes$mode" "$out/"*.java \
        "$root/java/src/com/gba2apk/game/"*.java "$here/ObserverProbe.java"
    "$java" -Xmx128m -XX:ActiveProcessorCount=2 -cp "$work/classes$mode" com.gba2apk.game.ObserverProbe "$mode"
done

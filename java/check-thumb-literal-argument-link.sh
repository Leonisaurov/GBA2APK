#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
if command -v "${j}javac" >/dev/null;then compiler=("${j}javac" --release 8)
else compiler=("${j}java" com.sun.tools.javac.Main -source 8 -target 8);fi
node "$root/tools/tests/thumb-literal-argument-link.js"
node - "$d" <<'JS'
const fs=require("node:fs"),d=process.argv[2],b=Buffer.alloc(0x500),ROM=0x08000000;
const h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
w(0,0xea00002e);b[0xb2]=0x96;
w(0xc0,0xe59fc000);w(0xc4,0xe12fff1c);w(0xc8,ROM+0x201);
h(0x200,0x4b0f);h(0x202,0x469e);h(0x204,0x2000);
h(0x206,0x490f);h(0x208,0x2220);h(0x20a,0xf803);h(0x20c,0xe7fe);
w(0x240,ROM+0x2a0-6);w(0x244,0x02002700);
h(0x2a0,0x274a);h(0x2a2,0x4770);
h(0x320,0xe000|((0x20a-0x324)>>1&2047)); // Independent edge enters the BL suffix.
h(0x36c,0x275b);h(0x36e,0x4770);
fs.writeFileSync(d+"/sample.gba",b);
fs.writeFileSync(d+"/alternate.json",JSON.stringify({seeds:[ROM+0x321,ROM+0x36d],observed:[],relocations:[]}));
JS
for mode in linear alternate;do
    profile="$root/tools/profile-empty.json"
    [[ $mode != alternate ]] || profile="$d/alternate.json"
    node "$root/tools/recompiler.js" "$d/sample.gba" 60 --java-dir "$d/g-$mode" \
        --profile "$profile" --no-cartridge --audit "$d/audit-$mode.json"
done
rm "$d/sample.gba"
node - "$d/audit-linear.json" <<'JS'
const assert=require("node:assert/strict"),s=JSON.stringify(require(process.argv[2]));
assert(s.includes('"form":"literal-args"'),"linear path never exercised the rule");
JS
cat > "$d/Probe.java" <<'JAVA'
package com.gba2apk.game;
final class Probe {
    static void equal(boolean ok,String why){if(!ok)throw new AssertionError(why);}
    public static void main(String[] args){
        equal(Program.NO_CARTRIDGE,"not detached");
        Game g=new Game(new byte[0]);g.R[15]=Program.ENTRY;
        for(int i=0;i<10&&g.pc()!=0x0800020c;i++){
            int key=g.pc()|((g.CPSR&Game.CPSR_T)!=0?1:0);
            equal(Program.run(g,key)!=0,"missing linear call");
        }
        equal(g.R[7]==0x4a&&g.R[14]==0x0800020d&&(g.CPSR&Game.CPSR_T)!=0,"wrong linear link return");
        if(!args[0].equals("alternate"))return;
        g.R[14]=0x08000367;g.R[15]=0x08000320;g.R[7]=0;
        equal(Program.run(g,0x08000321)!=0&&g.pc()==0x0800020a,"independent branch did not enter suffix");
        equal(Program.run(g,0x0800020b)!=0&&g.pc()==0x0800036c&&g.R[14]==0x0800020d,
            "BL suffix must use live LR including nonzero displacement, not a proved literal");
        equal(Program.run(g,0x0800036d)!=0&&g.pc()==0x0800020c&&g.R[7]==0x5b&&(g.CPSR&Game.CPSR_T)!=0,
            "wrong alternate Thumb call/return");
    }
}
JAVA
for mode in linear alternate;do
    "${compiler[@]}" -d "$d/c-$mode" "$d/g-$mode/"*.java "$root"/java/src/com/gba2apk/game/*.java "$d/Probe.java"
    "${j}java" -cp "$d/c-$mode" com.gba2apk.game.Probe "$mode"
done
echo 'PASS literal Thumb BL suffix and independent live-LR branch, without ROM'

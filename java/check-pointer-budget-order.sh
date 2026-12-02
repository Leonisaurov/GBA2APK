#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
if command -v "${j}javac" >/dev/null;then compiler=("${j}javac" --release 8)
else compiler=("${j}java" com.sun.tools.javac.Main -source 8 -target 8);fi
node "$root/tools/tests/pointer-budget-order.js" "$d"
rm "$d"/*.gba
cat >"$d/Probe.java" <<'JAVA'
package com.gba2apk.game;
final class Probe {
    public static void main(String[] args){
        boolean starved=args[0].equals("pointer-starved");
        Game g=new Game(new byte[0]);g.R[15]=Program.ENTRY;
        for(int i=0;i<16;i++){
            int pc=g.R[15];
            if(Program.run(g,pc)==0){
                if(starved&&pc==0x08000300&&g.rw(0x02000000)==pc&&g.R[5]==0&&g.R[6]==0)return;
                throw new AssertionError("unexpected missing key "+Integer.toHexString(pc));
            }
            if(g.R[5]==0xa5&&g.R[6]==0x65&&!starved)return;
        }
        throw new AssertionError("unexpected terminal markers in "+args[0]);
    }
}
JAVA
for mode in entry-direct pointer-early pointer-starved;do
    "${compiler[@]}" -d "$d/classes-$mode" "$d/$mode/"*.java "$root"/java/src/com/gba2apk/game/*.java "$d/Probe.java"
    "${j}java" -cp "$d/classes-$mode" com.gba2apk.game.Probe "$mode"
done
echo 'PASS same budget serves static call; permuting only guessed pointers can starve a distinct runtime callback'

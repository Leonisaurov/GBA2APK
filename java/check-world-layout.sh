#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d)
trap 'rm -rf -- "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/world-layout.js" "$d"
cat >"$d/Game.java" <<'JAVA'
package com.gba2apk.game;
final class Game {
    final int[] R=new int[16],memory=new int[8];
    int allowed,cartAddr,cartWidth,cartReads;
    int readProvedCartWord(int p,int data){cartAddr=p;cartWidth=4;cartReads++;return data;}
    int readProvedCartByte(int p,int data){cartAddr=p;cartWidth=1;cartReads++;return data;}
    int readProvedCartHalf(int p,int data){cartAddr=p;cartWidth=2;cartReads++;return p==overlay?(data^0x10):data;}
    int stackCount,canvasState,canvasWidth,canvasRows,canvasVertex,overlay;
    int copyStackWord(int off){int p=R[13]+off;return off==28?stackCount:p==canvasState?canvasWidth:p==canvasState+4?canvasRows:p==canvasState+8?canvasVertex:-1;}
    int fail(){throw new IllegalStateException("unexpected cartridge access");}
    int rb(int p){return fail();}
    int rw(int p){return fail();}
    int ldrh(int p){return fail();}
    int ldrsh(int p){return fail();}
    void wh(int p,int v){int d=p-allowed;if(d<0||(d&1)!=0||d/2>=memory.length)throw new AssertionError("write outside row");memory[d/2]=v;}
}
JAVA
for n in 2 3; do
  testdir="$d/world-$n"
  "${j}javac" --release 8 -d "$testdir" "$d/Game.java" "$testdir/NativeWorldLayout.java" "$root/java/tests/WorldLayoutProbe.java"
  read -r -a args <"$testdir/expected.txt"
  "${j}java" -cp "$testdir" com.gba2apk.game.WorldLayoutProbe "${args[@]}"
done

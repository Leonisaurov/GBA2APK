#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/fastset-rgb-palette.js" "$d"
cat > "$d/FastSetPaletteProbe.java" <<'JAVA'
package com.gba2apk.game;
final class FastSetPaletteProbe {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge dependency");
        Game actual=new Game(new byte[0]), expected=new Game(new byte[0]);
        final int dst=0x05000004,src=0x02000000;
        actual.wh(dst-2,0x55aa);actual.wh(dst+32,0x1234);
        for(int i=0;i<16;i++)expected.wh(src+2*i,(i*2)|(((15-i)*2)<<5)|(i<<10));
        expected.R[0]=src;expected.R[1]=dst;expected.R[2]=args[0].endsWith("-fill")?0x01000008:8;expected.swi(0x0c0000,0x08000200);
        actual.stepLogicFrame(700000);
        for(int i=0;i<16;i++)if(actual.rh(dst+2*i)!=expected.rh(dst+2*i))
            throw new AssertionError("incorrect color "+i);
        if(actual.rh(dst-2)!=0x55aa||actual.rh(dst+32)!=0x1234)
            throw new AssertionError("copy crossed its destination bounds");
    }
}
JAVA
for name in arm-copy thumb-copy arm-fill thumb-fill; do
  "${j}javac" --release 8 -d "$d/$name/classes" "$d/$name/"*.java \
    "$root/java/src/com/gba2apk/game/"*.java "$d/FastSetPaletteProbe.java"
  "${j}java" -cp "$d/$name/classes" com.gba2apk.game.FastSetPaletteProbe "$name"
done
echo 'PASS detached ARM and Thumb FastSet palettes equal a RAM-source reference and preserve both adjacent cells'

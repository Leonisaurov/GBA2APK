#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/sequential-rom-boundary.js" "$d"
cat > "$d/SequentialRomBoundaryProbe.java" <<'JAVA'
package com.gba2apk.game;
final class SequentialRomBoundaryProbe {
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("embedded cartridge");
        final String variant=args[0];
        final Game game=new Game(new byte[0]);
        final boolean thumb=variant.startsWith("thumb");
        final boolean complete=variant.endsWith("complete");
        if(complete){
            game.stepLogicFrame(700000);
            if(game.R[15]!=0x08000304||game.R[14]!=0x08000305)throw new AssertionError("complete BL did not return");
            return;
        }
        try{game.stepLogicFrame(700000);}
        catch(IllegalStateException expected){
            final int pc=thumb?0x08000302:0x08000304;
            if(game.R[15]!=pc||!expected.getMessage().contains("bloque sin traducir")||
                (thumb?game.R[14]!=0x08000304:game.R[2]!=7))throw new AssertionError("wrong boundary",expected);
            return;
        }
        throw new AssertionError("escaped image without reporting a missing block");
    }
}
JAVA
for name in thumb-empty thumb-odd arm-half thumb-complete; do
  "${j}javac" --release 8 -d "$d/$name/classes" "$d/$name/"*.java \
    "$root/java/src/com/gba2apk/game/"*.java "$d/SequentialRomBoundaryProbe.java"
  "${j}java" -cp "$d/$name/classes" com.gba2apk.game.SequentialRomBoundaryProbe "$name"
done
echo 'PASS three detached boundary failures advance PC once; complete Thumb BL returns normally'

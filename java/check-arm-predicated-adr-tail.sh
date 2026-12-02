#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/arm-predicated-adr-tail.js" "$d"
cat > "$d/PredicatedAdrTailProbe.java" <<'JAVA'
package com.gba2apk.game;
final class PredicatedAdrTailProbe {
  private static void run(boolean taken,boolean thumb){
    Game g=new Game(new byte[0]);
    if(taken)g.CPSR&=~Game.Z;
    else g.CPSR|=Game.Z;
    g.stepFrame(700000);
    if(g.frames()!=1||g.R[4]!=(taken?42:23)||
        ((g.CPSR&Game.CPSR_T)!=0)!=(taken&&thumb))throw new AssertionError("predicate or target ISA");
  }
  public static void main(String[] args){
    if(!Program.NO_CARTRIDGE)throw new AssertionError("unexpected cartridge");
    boolean thumb=Boolean.parseBoolean(args[0]);
    run(true,thumb);run(false,thumb);
  }
}
JAVA
for trial in arm-forward arm-back thumb literal-arm literal-thumb; do
  "${j}javac" --release 8 -d "$d/$trial/classes" "$d/$trial/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$d/PredicatedAdrTailProbe.java"
  thumb=false; [[ "$trial" != *thumb ]] || thumb=true
  "${j}java" -cp "$d/$trial/classes" com.gba2apk.game.PredicatedAdrTailProbe "$thumb"
done
echo 'PASS ten detached JVM paths: both predicates, ADR and literal LDR, ARM and Thumb state'

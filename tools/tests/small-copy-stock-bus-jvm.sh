#!/usr/bin/env bash
# Verify the production-emitted short memcpy byte helper against Game. No ROM.
set -euo pipefail
root=$(realpath "${1:-$(cd -- "$(dirname -- "$0")/../.." && pwd)}")
j=${JAVA:-java}
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
node - "$root" "$tmp" <<'JS'
require(process.argv[2]+"/tools/bios-visual-lowering").emit(process.argv[3],[],[],[[
    {source:0x08000500,link:0x08000421,values:[1,2,3,4,5]}
]]);
JS
cat > "$tmp/Program.java" <<'JAVA'
package com.gba2apk.game;
final class Program {
    static final int ENTRY=0x080000c0,SAVE_KIND=0,ROM_LENGTH=0x1000;
    static final String ROM_SHA256="original-fixture";
    static final boolean NO_CARTRIDGE=true;
    static int run(Game g,int k){throw new AssertionError("No guest dispatch");}
    static int scopedStringWord(Game g,int a){return -1;}
    static int stringResourceByte(int a){return a==0x08000501?0x7b:-1;}
}
JAVA
cat > "$tmp/Probe.java" <<'JAVA'
package com.gba2apk.game;
import java.util.*;
class Probe {
    static final int SRC=0x08000500, LINK=0x08000421;
    static void eq(int[] a,int... b){
        if(!Arrays.equals(a,b))throw new AssertionError(Arrays.toString(a)+" != "+Arrays.toString(b));
    }
    static void check(boolean ok,String message){if(!ok)throw new AssertionError(message);}
    // Replays only the original byte loop choreography, not guest dispatch
    // or compiler recognition; emitted helper is from production.
    static int[] copy(Game g,int src,int dst,int link,boolean lowered){
        int[] r=g.R, seen=new int[5];r[2]=4;r[3]=src;r[4]=r[5]=dst;r[14]=link;
        for(int i=0;i<5;i++){
            r[0]=lowered?NativeBiosVisual.smallCopy0(g):g.rb(r[3]);
            seen[i]=r[0];g.wb(r[4],r[0]);r[3]++;r[4]++;r[2]--;
        }
        eq(new int[]{r[2],r[3],r[4],r[5],r[14]},-1,src+5,dst+5,dst,link);
        return seen;
    }
    static Game blank(){return new Game(new byte[0]);}
    static void mainCase(int dst){
        Game g=blank();
        g.wordObserver=(read,a,v)->{throw new AssertionError("unexpected word transaction");};
        eq(copy(g,SRC,dst,LINK,true),1,0x7b,3,4,5);
        eq(new int[]{g.rb(dst),g.rb(dst+1),g.rb(dst+2),g.rb(dst+3),g.rb(dst+4)},1,0x7b,3,4,5);
        // Independent ordinary RB at the same scoped byte observes the resource.
        check(g.rb(SRC+1)==0x7b,"ordinary resource overlay missing");
        g.R[2]=3;g.R[3]=SRC+1;g.R[4]=dst+1;
        check(NativeBiosVisual.smallCopy0(g)==0x7b,"scoped read lost the ordinary overlay");
        Game over=blank();
        over.beginIndexedTileCopy(SRC,LINK,5,new String[]{"f0e0d0c0b0"});
        eq(copy(over,SRC,dst,LINK,false),15,14,13,12,11);
        eq(copy(over,SRC,dst,LINK,true),15,14,13,12,11);
        eq(copy(over,SRC,dst,LINK+2,true),15,14,13,12,11);
        int[] r=g.R;r[2]=3;r[3]=SRC+1;r[4]=dst+1;r[5]=dst;r[14]=LINK+2;
        check(NativeBiosVisual.smallCopy0(g)==0x7b,"wrong link must use resource");
        r[14]=LINK;r[4]++;
        check(NativeBiosVisual.smallCopy0(g)==0x7b,"wrong cursor must use resource");
        r[4]--;r[2]++;
        check(NativeBiosVisual.smallCopy0(g)==0x7b,"wrong progress must use resource");
        r[2]--;r[4]=dst+1;r[5]=0x03007ffd;r[4]=r[5]+1;
        check(NativeBiosVisual.smallCopy0(g)==0x7b,"cross-bank destination must use resource");
        // RAM fallback must be interleaved, not host arraycopy/memmove:
        // copying forward from X into X+1 repeatedly sees the new first byte.
        for(int i=0;i<6;i++)g.wb(dst+i,45+i);
        List<Integer> observed=new ArrayList<>();
        g.iwramReadObserver=observed::add;
        eq(copy(g,dst,dst+1,LINK,true),45,45,45,45,45);
        check(observed.equals(dst>>>24==3?Arrays.asList(dst,dst+1,dst+2,dst+3,dst+4):Collections.emptyList()),
            "RAM fallback introduced duplicate, missing, or out-of-order byte observations");
        g.iwramReadObserver=null;
        // Wrong provenance with no ordinary backing remains fail closed.
        r[3]=SRC+2;r[14]=LINK+2;
        try{NativeBiosVisual.smallCopy0(g);throw new AssertionError("missing byte granted");}
        catch(IllegalStateException e){check(e.getMessage().contains("lectura de cartucho no traducida"),"wrong failure");}
    }
    public static void main(String[] args){
        mainCase(0x02003000);mainCase(0x03003000);
        System.out.println("PASS scoped five-byte copy preserves overlay precedence, stock fallback, and ordered byte observations");
    }
}
JAVA
src="$root/java/src/com/gba2apk/game"
"$j" -Xmx128m -XX:ActiveProcessorCount=1 -m jdk.compiler/com.sun.tools.javac.Main \
  -d "$tmp/classes" "$src"/*.java "$tmp"/{Program,NativeBiosVisual,Probe}.java
(( $(du -sk "$tmp" | cut -f1) < 2048 ))
"$j" -Xmx64m -XX:ActiveProcessorCount=1 -cp "$tmp/classes" com.gba2apk.game.Probe

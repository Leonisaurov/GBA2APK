#!/usr/bin/env bash
# Verify the emitted scalar in the real detached runtime. No game or upload.
set -euo pipefail
root=$(realpath "${1:-$(cd -- "$(dirname -- "$0")/../.." && pwd)}")
j=${JAVA:-java}
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
node - "$root" "$tmp" <<'JS'
const {tileTransitionMixVariantLane}=require(process.argv[2]+"/tools/world-layout"),fs=require("node:fs");
const method=(b,i)=>`static void lane${i}(Game g,int[] R){${tileTransitionMixVariantLane(
    0x08000500+b,[{variant:0,attrs:0x08001a80+b},{variant:1,attrs:0x08001b80+b}],
    [{base:0x08001000+b,offsets:[65535,0,128]},{base:0x08001010+b,offsets:[65535,0,256]}],
    {mixLink:0x08000421+b,outerLink:0x08000441+b})}}`;
fs.writeFileSync(process.argv[3]+"/Emitted.java",`package com.gba2apk.game; class Emitted {${method(0,0)} ${method(0x600,1)}}`);
JS
cat > "$tmp/Program.java" <<'JAVA'
package com.gba2apk.game;
final class Program {
    static final int ENTRY=0x080000c0,SAVE_KIND=0,ROM_LENGTH=0x3000;
    static final String ROM_SHA256="fixture";
    static final boolean NO_CARTRIDGE=true;
    static int run(Game g,int k){throw new AssertionError("No guest dispatch");}
    static int scopedStringWord(Game g,int a){return -1;}
    static int stringResourceByte(int a){
        for(int b:new int[]{0,0x600}){
            if(a==0x08000503+b)return 0xfe; // overlay may differ from the proved variant
            if(a==0x0800051b+b)return 0x53; // reject unknown row, use ordinary fallback
        }
        return -1;
    }
}
JAVA
cat > "$tmp/Probe.java" <<'JAVA'
package com.gba2apk.game;
import java.util.Arrays;
class Probe {
    static void check(boolean ok,String why){if(!ok)throw new AssertionError(why);}
    static void run(int b,int variant,int perturb,int value,boolean refused){
        Game g=new Game(new byte[0]);int[] r=g.R;
        Arrays.fill(r,0x43123412);
        int d=0x08000500+b, f=0x08001000+b+16*variant, row=d+12*variant;
        int mix=0x08000421+b,outer=0x08000441+b;
        int sp=b==0?0x03003e00:0x02003e00;
        r[0]=row;r[4]=0x09004000; // deliberately different, live attrs pointer
        r[13]=sp;r[14]=mix;
        g.ww(sp+16,row);g.ww(sp+20,f+4);g.ww(sp+28,mix);g.ww(sp+36,f);g.ww(sp+48,outer);
        switch(perturb){
            case 1:r[14]-=2;break;
            case 2:g.ww(sp+28,mix-2);break;
            case 3:g.ww(sp+48,outer+2);break;
            case 4:g.ww(sp+16,row+12);break;
            case 5:g.ww(sp+36,f==0x08001000+b?f+16:f-16);break;
            case 6:g.ww(sp+20,f);break; // FFFF row
            case 7:g.ww(sp+20,f+12);break; // terminal
            case 8:r[13]=sp+(b==0?0x8000:0x40000);break;
            case 9:r[0]=d+24;g.ww(sp+16,r[0]);break;
            case 10:g.beginIndexedTileCopy(row,0x08000421+b,4,new String[]{"00102080"});break;
        }
        int[] expected=r.clone();if(!refused)expected[0]=value;
        g.wordObserver=(read,a,v)->{throw new AssertionError("byte read emitted word access");};
        g.iwramReadObserver=a->{throw new AssertionError("extra stack observer");};
        boolean failed=false;
        try{if(b==0)Emitted.lane0(g,r);else Emitted.lane1(g,r);}
        catch(IllegalStateException e){
            if(!refused||!e.getMessage().contains("lectura de cartucho no traducida"))throw e;
            failed=true;
        }
        check(failed==refused&&Arrays.equals(r,expected),"not a scalar LDRB");
        g.wordObserver=null;g.iwramReadObserver=null;
        try{g.rb(0x08001a80+b);throw new AssertionError("attribute data leaked");}
        catch(IllegalStateException e){check(e.getMessage().contains("lectura de cartucho no traducida"),"wrong payload failure");}
    }
    public static void main(String[] args){
        for(int b:new int[]{0,0x600}){
            run(b,0,0,0xfe,false);
            run(b,1,0,1,false);
            run(b,0,10,8,false); // two-digit packed nibble overlay wins over resource
            run(b,1,9,0x53,false);
            for(int p:new int[]{1,2,3,4,5,6,7,8})run(b,1,p,0,true);
        }
        System.out.println("PASS mixer LDRB R0, overlay independence, fallback, two banks and no attribute grant");
    }
}
JAVA
src="$root/java/src/com/gba2apk/game"
"$j" -Xmx128m -XX:ActiveProcessorCount=1 -m jdk.compiler/com.sun.tools.javac.Main \
  -d "$tmp/classes" "$src"/*.java "$tmp"/{Program,Emitted,Probe}.java
(( $(du -sk "$tmp" | cut -f1) < 3072 ))
"$j" -Xmx64m -XX:ActiveProcessorCount=1 -cp "$tmp/classes" com.gba2apk.game.Probe

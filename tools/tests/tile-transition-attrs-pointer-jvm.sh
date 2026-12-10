#!/usr/bin/env bash
# Verify the emitted scalar in the real detached runtime. No game or upload.
set -euo pipefail
root=$(realpath "${1:-$(cd -- "$(dirname -- "$0")/../.." && pwd)}")
j=${JAVA:-java}
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
node - "$root" "$tmp" <<'JS'
const {tileTransitionAttrsPointerLane}=require(process.argv[2]+"/tools/world-layout"),fs=require("node:fs");
const method=(b,i)=>`static void lane${i}(Game g,int[] R){${tileTransitionAttrsPointerLane(
    0x08000500+b,[{variant:0,attrs:0x08001a80+b},{variant:1,attrs:0x08001b80+b}],
    [{base:0x08001000+b,offsets:[65535,0,128]},{base:0x08001010+b,offsets:[65535,0,256]}],
    {link:0x08000421+b,outerLink:0x08000441+b,drawLink:0x08000461+b,destination:0x06007f00})}}`;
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
            if(a==0x08000509+b)return 0x22; // one lane overlay on row 0
            int d=a-(0x08000520+b);
            if(d>=0&&d<4)return (0x6a314052>>>(8*d))&255; // original fallback at non-row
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
        int inner=0x08000421+b,outer=0x08000441+b,ret=0x08000461+b;
        int sp=b==0?0x03003f00:0x02003f00;
        r[0]=ret;r[1]=0x06007f00;r[2]=64;r[4]=row;r[5]=f+4;r[13]=sp;r[14]=inner;
        g.ww(sp+4,f);g.ww(sp+8,row);g.ww(sp+16,outer);
        switch(perturb){
            case 1:r[0]-=2;break;
            case 2:r[14]-=2;break;
            case 3:g.ww(sp+16,outer+2);break;
            case 4:g.ww(sp+8,row+12);break;
            case 5:g.ww(sp+4,f==0x08001000+b?f+16:f-16);break;
            case 6:r[5]=f;break; // FFFF row
            case 7:r[5]=f+12;break; // terminal
            case 8:r[2]=63;break;
            case 9:r[1]+=32;break;
            case 10:r[4]=d+24;g.ww(sp+8,r[4]);break; // ordinary fallback succeeds
            case 11:r[13]=sp+(b==0?0x8000:0x40000);break;
            case 12:g.beginIndexedTileCopy(row+8,inner,1,new String[]{"a0"});break;
        }
        int[] expected=r.clone(),events={0};
        if(!refused)expected[3]=value;
        int n4=g.rw(sp+4),n8=g.rw(sp+8),n16=g.rw(sp+16);
        g.wordObserver=(read,a,v)->{
            check(read&&a==r[4]+8&&v==value,"wrong byte-lane precedence or observed word");events[0]++;
        };
        g.iwramReadObserver=a->{throw new AssertionError("extra stack observer");};
        boolean failed=false;
        try{if(b==0)Emitted.lane0(g,r);else Emitted.lane1(g,r);}
        catch(IllegalStateException e){
            if(!refused||!e.getMessage().contains("lectura de cartucho no traducida"))throw e;
            failed=true;
        }
        check(failed==refused&&Arrays.equals(r,expected)&&events[0]==(refused?0:1),"not a scalar LDR");
        g.wordObserver=null;g.iwramReadObserver=null;
        check(n4==g.rw(sp+4)&&n8==g.rw(sp+8)&&n16==g.rw(sp+16),"stack modified");
        try{g.rb(0x08001a80+b);throw new AssertionError("payload leaked");}
        catch(IllegalStateException e){check(e.getMessage().contains("lectura de cartucho no traducida"),"wrong payload failure");}
        check(g.rh(0x06007f00)==0,"pointer read performed an upload");
    }
    public static void main(String[] args){
        for(int b:new int[]{0,0x600}){
            int row0=(0x08001a80+b)&~0xff00|0x2200;
            run(b,0,0,row0,false);
            run(b,1,0,0x08001b80+b,false);
            run(b,0,12,row0&~255|0x0a,false);
            run(b,1,10,0x6a314052,false);
            for(int p:new int[]{1,2,3,4,5,6,7,8,9,11})run(b,1,p,0,true);
        }
        System.out.println("PASS scalar attrs pointer R3, return/frame guards, word observer, overlays/fallback, no bytes or upload");
    }
}
JAVA
src="$root/java/src/com/gba2apk/game"
"$j" -Xmx128m -XX:ActiveProcessorCount=1 -m jdk.compiler/com.sun.tools.javac.Main \
  -d "$tmp/classes" "$src"/*.java "$tmp"/{Program,Emitted,Probe}.java
(( $(du -sk "$tmp" | cut -f1) < 3072 ))
"$j" -Xmx64m -XX:ActiveProcessorCount=1 -cp "$tmp/classes" com.gba2apk.game.Probe

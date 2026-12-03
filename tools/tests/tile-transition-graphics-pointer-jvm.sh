#!/usr/bin/env bash
# Test the exact generated Java lane, with the production bus and no ROM.
set -euo pipefail
root=$(realpath "${1:-$(cd -- "$(dirname -- "$0")/../.." && pwd)}")
j=${JAVA:-java}
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
node - "$root" "$tmp" <<'JS'
const {tileTransitionGraphicsPointerLane}=require(process.argv[2]+"/tools/world-layout"),fs=require("node:fs");
const method=(bias,i)=>`static void lane${i}(Game g,int[] R){${tileTransitionGraphicsPointerLane(
  0x08000500+bias,[{variant:0,graphics:0x08002600+bias},{variant:1,graphics:0x08002a00+bias}],
  [{base:0x08001000+bias,offsets:[65535,0,64]},
   {base:0x08001010+bias,offsets:[65535,0,128]}],0x08000421+bias)
}}`;
fs.writeFileSync(process.argv[3]+"/Emitted.java",`package com.gba2apk.game;
class Emitted { ${method(0,0)} ${method(0x600,1)} }`);
JS
cat > "$tmp/Program.java" <<'JAVA'
package com.gba2apk.game;
final class Program {
    static final int ENTRY=0x080000c0,SAVE_KIND=0,ROM_LENGTH=0x4000;
    static final String ROM_SHA256="synthetic";
    static final boolean NO_CARTRIDGE=true;
    static int run(Game g,int key){throw new AssertionError("No guest dispatch");}
    static int scopedStringWord(Game g,int a){return -1;}
    static int stringResourceByte(int a){
        for(int bias:new int[]{0,0x600}){
            int p=a-(0x08000500+bias+28);
            if(p>=0&&p<4)return (0x08002c00>>>(8*p))&255; // terminal raw fallback control
        }
        return -1;
    }
}
JAVA
cat > "$tmp/Probe.java" <<'JAVA'
package com.gba2apk.game;
import java.util.Arrays;
import java.util.ArrayList;
final class Probe {
    static int call(int b,int owner,int base,int row,int offset,int link,int sp,int want,boolean denied,boolean overlay){
        Game g=new Game(new byte[0]);int[] r=g.R;Arrays.fill(r,0x76543210);
        r[13]=sp;r[14]=link;r[4]=owner;r[5]=row;r[1]=offset;
        if((sp&3)==0)g.ww(sp+4,base);
        if(overlay)g.beginIndexedTileCopy(owner+5,-1,1,new String[]{"e4"});
        ArrayList<Integer> observed=new ArrayList<>();
        g.wordObserver=(read,address,value)->{if(!read)throw new AssertionError("Unexpected write");
            observed.add(address);};
        int[] expected=r.clone();
        if(!denied)expected[0]=want;
        try{
            if(b==0)Emitted.lane0(g,r);else Emitted.lane1(g,r);
            if(denied)throw new AssertionError("Unexpected typed pointer");
        }catch(IllegalStateException e){
            if(!denied||!e.getMessage().contains("lectura de cartucho no traducida"))throw e;
        }
        if(!Arrays.equals(r,expected))throw new AssertionError("Changed unrelated lanes");
        if(denied?observed.size()!=0:observed.size()!=1||observed.get(0)!=owner+4)
            throw new AssertionError("Not exactly the original pointer read: "+observed);
        return r[0];
    }
    public static void main(String[] args){
        for(int b:new int[]{0,0x600}){
            int dir=0x08000500+b,a=0x08001000+b,c=a+16,ret=0x08000421+b;
            int first=0x08002600+b,second=0x08002a00+b,stack=b==0?0x03003f00:0x02003f00;
            call(b,dir,a,a+4,0,ret,stack,first,false,false);
            call(b,dir,a,a+8,64,ret,stack,first,false,false);
            call(b,dir+12,c,c+8,128,ret,stack,second,false,false);
            int overlay=(first&~0xff00)|0x4e00;
            call(b,dir,a,a+8,64,ret,stack,overlay,false,true);
            call(b,dir+24,a,a+4,0,ret,stack,0x08002c00,false,false); // actual raw fallback
            call(b,dir,a,a,65535,ret,stack,0,true,false);
            call(b,dir,a,a+4,64,ret,stack,0,true,false); // another legal offset is not this frame
            call(b,dir,a,a+8,128,ret,stack,0,true,false);
            call(b,dir,a,a+12,64,ret,stack,0,true,false); // terminator is not a frame
            call(b,dir,c,c+4,0,ret,stack,0,true,false); // table belongs to other variant
            call(b,dir,c,a+4,0,ret,stack,0,true,false); // borrowed frame address
            call(b,dir+4,a,a+4,0,ret,stack,0,true,false);
            call(b,dir,a,a+4,0,ret-2,stack,0,true,false);
            call(b,dir,a,a+4,0,ret,stack+1,0,true,false);
            call(b,dir,a,a+4,0,ret,stack+0x40000,0,true,false);
        }
        System.out.println("PASS relocated non-FFFF pointers, overlays, raw fallback, 20 declines and exact bus lane");
    }
}
JAVA
src="$root/java/src/com/gba2apk/game"
"$j" -Xmx128m -XX:ActiveProcessorCount=1 -m jdk.compiler/com.sun.tools.javac.Main \
  -d "$tmp/classes" "$src"/*.java "$tmp"/{Program,Emitted,Probe}.java
scratch=$(du -sk "$tmp" | cut -f1)
(( scratch < 4096 ))
"$j" -Xmx64m -XX:ActiveProcessorCount=1 -cp "$tmp/classes" com.gba2apk.game.Probe

#!/usr/bin/env bash
# Optional real JVM companion; no ROM generation or game compilation.
set -euo pipefail
root=$(realpath "${1:-$(cd -- "$(dirname -- "$0")/../.." && pwd)}")
j=${JAVA:-java}
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
node - "$root" "$tmp" <<'JS'
const {tileTransitionOffsetLane}=require(process.argv[2]+"/tools/world-layout"),fs=require("node:fs");
const method=(bias,i,second=false)=>`static void lane${i}(Game g,int[] R){${tileTransitionOffsetLane(
  0x08000500+bias,2,[{base:0x08001000+bias,offsets:[65535,0,64]},
    {base:0x08001010+bias,offsets:[65535,32,96]}],0x08000421+bias,second)
}}`;
fs.writeFileSync(process.argv[3]+"/Emitted.java",`package com.gba2apk.game;
class Emitted { ${method(0,0)} ${method(0x600,1)} ${method(0,2,true)} ${method(0x600,3,true)} }`);
JS
cat > "$tmp/Program.java" <<'JAVA'
package com.gba2apk.game;
final class Program {
    static final int ENTRY=0x080000c0,SAVE_KIND=0,ROM_LENGTH=0x2000;
    static final String ROM_SHA256="fixture";
    static final boolean NO_CARTRIDGE=true;
    static int run(Game g,int key){throw new AssertionError("No guest dispatch");}
    static int scopedStringWord(Game g,int a){return -1;}
    static int stringResourceByte(int a){
        for(int b:new int[]{0,0x600}) {
            if(a==0x08001016+b)return 0x55; // single-byte overlay on a typed lane
            if(a==0x0800100e+b)return 0x27; // both bytes only at first bank's stop
            if(a==0x0800100f+b)return 0x83;
        }
        return -1;
    }
}
JAVA
cat > "$tmp/Probe.java" <<'JAVA'
package com.gba2apk.game;
import java.util.Arrays;
class Probe {
    static void run(int b,int row,int bank,int lr,int owner,int stack,int result,boolean fail,boolean transientCopy){
        Game g=new Game(new byte[0]);int[] r=g.R;
        Arrays.fill(r,0x76543210);
        r[13]=stack;r[4]=owner;r[5]=row;r[14]=lr;
        if((stack&3)==0)g.ww(stack+4,bank);
        if(transientCopy)g.beginPaletteCopy(row+2,lr,new int[]{0x00ffffff});
        int[] expected=r.clone();
        if(!fail)expected[1]=result;
        try{
            if(b==0)Emitted.lane0(g,r);else Emitted.lane1(g,r);
            if(fail)throw new AssertionError("Unexpected admitted lane");
        }catch(IllegalStateException denied){
            if(!fail||!denied.getMessage().contains("lectura de cartucho no traducida"))throw denied;
        }
        if(!Arrays.equals(r,expected))throw new AssertionError("Wrong CPU result");
        if((stack&3)==0&&g.rw(stack+4)!=bank)throw new AssertionError("Stack mutated");
    }
    static void secondary(int b,int row,int bank,int lr,int owner,int initialRef,int compared,
                          int result,boolean fail,boolean transientCopy){
        Game g=new Game(new byte[0]);int[] r=g.R;
        Arrays.fill(r,0x76543210);
        r[0]=initialRef;r[1]=compared;r[4]=owner;r[5]=row;r[14]=lr;
        r[13]=b==0?0x03003f00:0x02003f00;
        g.ww(r[13]+4,bank);
        if(transientCopy)g.beginPaletteCopy(row+2,lr,new int[]{0x00ffffff});
        int[] expected=r.clone();
        if(!fail)expected[1]=result;
        g.iwramReadObserver=a->{throw new AssertionError("Unexpected stack bus read");};
        g.wordObserver=(rd,a,v)->{throw new AssertionError("Unexpected word bus event");};
        try{
            if(b==0)Emitted.lane2(g,r);else Emitted.lane3(g,r);
            if(fail)throw new AssertionError("Unexpected secondary lane");
        }catch(IllegalStateException denied){
            if(!fail||!denied.getMessage().contains("lectura de cartucho no traducida"))throw denied;
        }
        if(!Arrays.equals(r,expected))throw new AssertionError("Wrong secondary CPU result");
    }
    public static void main(String[] args){
        for(int b:new int[]{0,0x600}){
            int first=0x08001000+b,second=first+16,ret=0x08000421+b,dir=0x08000500+b;
            int stack=b==0?0x03003f00:0x02003f00;
            run(b,first,first,ret,dir,stack,0xffff,false,false);
            run(b,first+4,first,ret,dir+12,stack,0,false,false);
            run(b,second+4,second,ret,dir,stack,0x55,false,false);
            run(b,second+4,second,ret,dir,stack,0x7fff,false,true);
            run(b,first+12,first,ret,dir,stack,0x8327,false,false); // original fallback succeeds
            run(b,second,first,ret,dir,stack,0,true,false);
            run(b,first+8,second,ret,dir,stack,0,true,false);
            run(b,first,first,ret-2,dir,stack,0,true,false);
            run(b,first,first,ret,dir+24,stack,0,true,false);
            run(b,first,first,ret,dir,stack+1,0,true,false);
            run(b,first,first,ret,dir,stack+0x40000,0,true,false);
            secondary(b,first+4,first,ret,dir,0xffff,0,0,false,false);
            secondary(b,second+4,second,ret,dir,0xffff,0x55,0x55,false,false);
            secondary(b,second+4,second,ret,dir,0xffff,0x55,0x7fff,false,true);
            secondary(b,first,first,ret,dir,0xffff,7,0,true,false); // static FFFF never gets typed at this site
            secondary(b,first,first,ret,dir,0xffff,7,0x7fff,false,true); // but original overlay fallback works
            secondary(b,first+4,first,ret,dir,0xffff,0xffff,0,true,false);
            secondary(b,first+4,first,ret,dir,0xfffe,0,0,true,false);
            secondary(b,first+4,first,ret,dir,-1,0,0,true,false);
            secondary(b,first+4,first,ret,dir,0xffff,-1,0,true,false);
            secondary(b,first+4,first,ret-2,dir,0xffff,0,0,true,false);
            secondary(b,first+4,second,ret,dir,0xffff,0,0,true,false);
            secondary(b,first+4,first,ret,dir+24,0xffff,0,0,true,false);
            secondary(b,first+12,first,ret,dir,0xffff,0,0x8327,false,false); // terminal fallback only
        }
        System.out.println("PASS real JVM first/second LDRH: IWRAM/EWRAM stack, live CMP, independent sentinel and original fallback, no ROM");
    }
}
JAVA
src="$root/java/src/com/gba2apk/game"
"$j" -Xmx128m -XX:ActiveProcessorCount=1 -m jdk.compiler/com.sun.tools.javac.Main \
  -d "$tmp/classes" "$src"/*.java "$tmp"/{Program,Emitted,Probe}.java
scratch=$(du -sk "$tmp" |cut -f1)
(( scratch<8192 ))
"$j" -Xmx64m -XX:ActiveProcessorCount=1 -cp "$tmp/classes" com.gba2apk.game.Probe

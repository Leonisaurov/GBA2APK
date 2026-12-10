#!/usr/bin/env bash
# The real runtime executes the emitted LDRB substitutions without a game.
set -euo pipefail
root=$(realpath "${1:-$(cd -- "$(dirname -- "$0")/../.." && pwd)}")
j=${JAVA:-java}
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
node - "$root" "$tmp" <<'JS'
const {tileTransitionDelayLane}=require(process.argv[2]+"/tools/world-layout"),fs=require("node:fs");
const rows=[[0,0x03001008],[0x600,0x02002808]];
const methods=rows.map(([b,arena],i)=>[false,true].map((advance,j)=>
    `static void lane${2*i+j}(Game g,int[] R){${tileTransitionDelayLane(
        0x08000500+b,2,[{base:0x08001000+b,delays:[3,11,7,0]},{base:0x08001010+b,delays:[9,1,4,0]}],
        0x08000421+b,arena,advance)}}`).join("\n")).join("\n");
fs.writeFileSync(process.argv[3]+"/Emitted.java",`package com.gba2apk.game; class Emitted { ${methods} }`);
JS
cat > "$tmp/Program.java" <<'JAVA'
package com.gba2apk.game;
final class Program {
    static final int ENTRY=0x080000c0,SAVE_KIND=0,ROM_LENGTH=0x2000;
    static final String ROM_SHA256="fixture";
    static final boolean NO_CARTRIDGE=true;
    static int checks,lastAddress;
    static int run(Game g,int key){throw new AssertionError("No guest dispatch");}
    static int scopedStringWord(Game g,int a){return -1;}
    static int stringResourceByte(int a){
        checks++;lastAddress=a;
        for(int b:new int[]{0,0x600}){
            if(a==0x08001014+b)return 0x55; // ordinary resource overrides active metadata
            if(a==0x0800101c+b)return 0x32; // ordinary resource also at this terminal
            if(a==0x08001005+b)return 0x91; // reserved lane only on ordinary fallback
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
    static void run(int b,boolean advance,int addr,int bank,int savedLink,int task,int dir,int stack,
                    int result,boolean fail,boolean transientCopy,int expectedRamReads){
        Game g=new Game(new byte[0]);int[] r=g.R;
        Arrays.fill(r,0x76543210);
        r[0]=addr;r[4]=task;r[5]=bank;r[6]=dir;r[13]=stack;
        // Worker may have called draw (LR is then different); the PUSHed
        // caller return is the only link accepted by the proof.
        r[14]=0x08002223;
        if((stack&3)==0)g.ww(stack+12,savedLink);
        if(addr==0x03000700)g.wb(addr,0xa5);
        if(transientCopy)g.beginIndexedTileCopy(addr,0x08002223,1,new String[]{"c0"});
        int[] expected=r.clone(), word={0},ram={0};
        g.wordObserver=(read,a,v)->word[0]++;
        g.iwramReadObserver=a->{check(a==addr&&addr==0x03000700,"extra observer read");ram[0]++;};
        Program.checks=0;Program.lastAddress=0;
        if(!fail)expected[0]=result;
        boolean refused=false;
        try{
            if(b==0){if(advance)Emitted.lane1(g,r);else Emitted.lane0(g,r);}
            else {if(advance)Emitted.lane3(g,r);else Emitted.lane2(g,r);}
        }catch(IllegalStateException denied){
            if(!fail||!denied.getMessage().contains("lectura de cartucho no traducida"))throw denied;
            refused=true;
        }
        check(fail==refused,"wrong admission");
        check(Arrays.equals(r,expected),"wrong CPU result at "+Integer.toHexString(addr));
        check(word[0]==0&&ram[0]==expectedRamReads,"wrong ordinary observer traffic");
        int cartReads=transientCopy||expectedRamReads>0?0:1;
        check(Program.checks==cartReads&&(cartReads==0||Program.lastAddress==addr),"wrong resource reads");
        g.wordObserver=null;g.iwramReadObserver=null;
        if((stack&3)==0)check(g.rw(stack+12)==savedLink,"stack mutated");
    }
    public static void main(String[] args){
        for(int b:new int[]{0,0x600}){
            int first=0x08001000+b,second=first+16,link=0x08000421+b,dir=0x08000500+b;
            int task=b==0?0x03001008:0x02002808,stack=b==0?0x03003f00:0x02003f00;
            run(b,false,first,first,link,task,dir,stack,3,false,false,0);
            run(b,false,second+4,second,link,task+40,dir+12,stack,0x55,false,false,0);
            run(b,false,second+4,second,link,task+40,dir+12,stack,0x0c,false,true,0);
            run(b,false,first+12,first,link,task,dir,stack,0,true,false,0);
            run(b,false,second+12,second,link,task,dir,stack,0x32,false,false,0); // fallback, not hidden sentinel
            run(b,true,first+12,first,link,task+600,dir,stack,0,false,false,0);
            run(b,true,first+12,first,link,task,dir,stack,0x0c,false,true,0); // no forced zero
            run(b,true,second+12,second,link,task,dir,stack,0x32,false,false,0);
            run(b,true,first,first,link,task,dir,stack,0,true,false,0); // first row denied in advance
            run(b,true,first+5,first,link,task,dir,stack,0x91,false,false,0); // reserved fallback
            for(boolean next:new boolean[]{false,true}){
                run(b,next,first+8,second,link,task,dir,stack,0,true,false,0);
                run(b,next,first+4,first,link-2,task,dir,stack,0,true,false,0);
                run(b,next,first+4,first,link,task,dir+24,stack,0,true,false,0);
                run(b,next,first+4,first,link,task+640,dir,stack,0,true,false,0);
                run(b,next,first+4,first,link,task+1,dir,stack,0,true,false,0);
                run(b,next,first+4,first,link,task+(b==0?0x8000:0x40000),dir,stack,0,true,false,0);
                run(b,next,first+4,first,link,task,dir,stack+1,0,true,false,0);
                run(b,next,0x03000700,first,link,task,dir,stack,0xa5,false,false,1);
            }
        }
        System.out.println("PASS JVM detached delay lanes: both sites and RAM layouts, overlay/fallback/sentinel, exact observers");
    }
}
JAVA
src="$root/java/src/com/gba2apk/game"
"$j" -Xmx128m -XX:ActiveProcessorCount=1 -m jdk.compiler/com.sun.tools.javac.Main \
  -d "$tmp/classes" "$src"/*.java "$tmp"/{Program,Emitted,Probe}.java
scratch=$(du -sk "$tmp" |cut -f1)
(( scratch<8192 ))
"$j" -Xmx64m -XX:ActiveProcessorCount=1 -cp "$tmp/classes" com.gba2apk.game.Probe
printf 'Scratch: %d KiB\n' "$scratch"

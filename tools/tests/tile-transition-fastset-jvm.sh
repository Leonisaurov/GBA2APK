#!/usr/bin/env bash
# Compiler-generated guarded path and exact ordinary CpuFastSet fallback.
set -euo pipefail
root=$(realpath "${1:-$(cd -- "$(dirname -- "$0")/../.." && pwd)}")
j=${JAVA:-java}
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
node - "$root" "$tmp" <<'JS'
const {proveTileTransitionAtoms,emit,prepare}=require(process.argv[2]+"/tools/world-layout"),assert=require("node:assert/strict");
const BASE=0x08000000,rom=Buffer.alloc(0x6000),groups=[];
for(let q=0x1000;q<0x5000;q+=4)rom.writeUInt32LE((0x90c70000^(q*0x10203))>>>0,q);
for(const bias of [0,0x1000]){
    const row=BASE+0x540+bias,a=BASE+0x900+bias,b=a+32,s=BASE+0x1818+bias;
    groups.push({site:BASE+0x401+bias-1,link:BASE+0x471+bias,drawLink:BASE+0x549+bias,
        outerLink:BASE+0x617+bias,destination:0x06002e00+bias,routes:[
            {row,frameBase:a,frame:a+4,source:s},
            {row,frameBase:a,frame:a+8,source:s+128}, // same-row shared tail
            {row:row+12,frameBase:b,frame:b+4,source:s-160}, // different row, same atom phase
        ]});
}
const ranges=groups.flatMap(g=>g.routes),over=(a,n,b,m)=>a<b+m&&b<a+n,
    g=groups[0],s=g.routes[0].source;
const deny=proveTileTransitionAtoms(rom,groups,[]);
assert(!deny.assets);assert.equal(deny.stats.status,"no-fence");
const blank=prepare(Buffer.alloc(0x500));
assert.equal(blank.hasTileTransitionAssetCandidates,false);
assert.equal(blank.finalizeTileTransitionAssets(()=>false).stats.status,"no-candidates");
const conf=proveTileTransitionAtoms(rom,groups,[[s+33,1]],()=>false);
assert.equal(conf.stats.localConflict,2);
assert.equal(conf.assets.transfers[0].routes.length,1); // one protected byte takes both touching windows
const cross=proveTileTransitionAtoms(rom,[{...g,routes:[...g.routes,{...g.routes[0],source:s+4}]}],[],()=>false);
assert.equal(cross.stats.phaseConflict,4);assert(!cross.assets);
const late=proveTileTransitionAtoms(rom,groups,[],(a,n)=>over(a,n,s+161,1)?undefined:false);
assert.equal(late.stats.lateConflict,2);
const far=proveTileTransitionAtoms(rom,[{...g,routes:[
    {row:1,frameBase:1,frame:1,source:BASE+rom.length-128},{row:2,frameBase:2,frame:2,source:s+2},
]}],[],()=>false);
assert(!far.assets);
const observed=[];
const proven=proveTileTransitionAtoms(rom,groups,
    [[s-161,1],[s+384,1]],(a,n)=>{observed.push([a,n]);return false;});
assert.deepEqual(proven.stats,{status:"finalized",windows:6,admitted:6,atoms:34,bytes:1088,
    localConflict:0,lateConflict:0,phaseConflict:0});
assert.equal(proven.sites.size,2);assert.equal(observed.length,34);
assert(observed.every(([a,n])=>a%32===24&&n===32));
const cfg=[];cfg.tileTransitionAssets=proven.assets;emit(process.argv[3],cfg);
JS
cat > "$tmp/Program.java" <<'JAVA'
package com.gba2apk.game;
final class Program {
    static final int ENTRY=0x080000c0,SAVE_KIND=0,ROM_LENGTH=0x6000;
    static final String ROM_SHA256="synthetic";
    static final boolean NO_CARTRIDGE=true;
    static int run(Game g,int key){throw new AssertionError("No guest dispatch");}
    static int scopedStringWord(Game g,int a){return -1;}
    static int stringResourceByte(int a){return -1;}
}
JAVA
cat > "$tmp/Probe.java" <<'JAVA'
package com.gba2apk.game;
import java.util.ArrayList;
import java.util.Arrays;
final class Probe {
    static int word(int a){return 0x90c70000^((a-0x08000000)*0x10203);}
    static void run(int i,int page,int perturb,boolean overlay){
        int b=i*0x1000,dir=0x08000540+b,f=0x08000900+b,s=0x08001818+b,d=0x06002e00+b;
        int[] offsets={0,128,-160};
        int caller=0x08000471+b,draw=0x08000549+b,worker=0x08000617+b;
        Game g=new Game(new byte[0]);int[] r=g.R;
        g.CPSR|=32;
        r[13]=i==0?0x03002000:0x02002100;
        r[14]=caller;r[4]=dir+(page==2?12:0);r[5]=f+(page==2?36:page==0?4:8);
        r[0]=s+offsets[page];r[1]=d;r[2]=64;
        int sp=r[13];g.ww(sp,draw);g.ww(sp+8,f+(page==2?32:0));g.ww(sp+12,r[4]);g.ww(sp+20,worker);
        g.ww(d-4,0x12345678);g.ww(d+256,0x87654321);
        if(overlay)g.beginIndexedTileCopy(r[0]+5,-1,1,new String[]{"e4"});
        switch(perturb){
            case 1:r[14]-=2;break;
            case 2:g.ww(sp,draw-2);break;
            case 3:g.ww(sp+8,f+4);break;
            case 4:g.ww(sp+12,r[4]+12);break;
            case 5:g.ww(sp+20,worker-2);break;
            case 6:r[5]+=1;break;
            case 7:r[2]=65;break;
            case 8:r[2]|=0x01000000;break;
            case 9:r[1]+=32;break;
            case 10:r[0]+=4;break;
            case 11:r[4]+=24;g.ww(sp+12,r[4]);break;
            case 12:r[0]=0x02001000;for(int q=0;q<256;q+=4)g.ww(r[0]+q,word(r[0]+q));break;
            case 13:r[13]+=0x40000;break;
        }
        final int source=r[0],dest=r[1];
        ArrayList<Integer> reads=new ArrayList<>(),writes=new ArrayList<>();
        g.wordObserver=(read,a,v)->{
            if(read){
                if(reads.size()!=writes.size())throw new AssertionError("Read ahead");
                reads.add(a);
            }else{
                if(reads.size()!=writes.size()+1)throw new AssertionError("Write before source read");
                writes.add(a);
            }
        };
        int[] old=r.clone();boolean used=false,failed=false;
        try{
            used=i==0?NativeWorldLayout.tileTransitionCopy0(g):NativeWorldLayout.tileTransitionCopy1(g);
            if(!used)g.swi(12,0x08000400+b); // exact original translation
        }catch(IllegalStateException e){
            if(!e.getMessage().contains("cartucho no traducida"))throw e;
            failed=true;
        }
        g.wordObserver=null;
        if(!Arrays.equals(old,r))throw new AssertionError("Registers changed");
        if(perturb==0||perturb==12){
            if(used!=(perturb==0)||failed||reads.size()!=64||writes.size()!=64)
                throw new AssertionError("Wrong transfer size or path");
            for(int q=0;q<64;q++){
                int want=word(source+4*q);
                if(overlay&&q==1)want=(want&~0xff00)|0x4e00;
                if(reads.get(q)!=source+4*q||writes.get(q)!=dest+4*q||g.rw(dest+4*q)!=want)
                    throw new AssertionError("Wrong word, overlay or order");
            }
        }else if(used||!failed||!reads.isEmpty()||!writes.isEmpty())throw new AssertionError("Guard failed open");
        if(g.rw(d-4)!=0x12345678||g.rw(d+256)!=0x87654321)throw new AssertionError("Neighbor changed");
    }
    public static void main(String[] args){
        for(int i=0;i<2;i++){
            for(int page=0;page<3;page++)run(i,page,0,page==1);
            for(int bad=1;bad<=13;bad++)run(i,0,bad,false);
        }
        System.out.println("PASS two relocated original FastSet shapes, 6 shared windows, per-word overlay, order, fallback and 24 declined contexts");
    }
}
JAVA
src="$root/java/src/com/gba2apk/game"
"$j" -Xmx128m -XX:ActiveProcessorCount=1 -m jdk.compiler/com.sun.tools.javac.Main \
  -d "$tmp/classes" "$src"/*.java "$tmp"/{Program,NativeWorldLayout,Probe}.java
scratch=$(du -sk "$tmp" | cut -f1); (( scratch < 5120 ))
"$j" -Xmx64m -XX:ActiveProcessorCount=1 -cp "$tmp/classes" com.gba2apk.game.Probe

"use strict";
// Observe detached ARM/Thumb dispatch lifetime at each write beat of a
// scheduled DMA after a stock DMA3 install. The direct guard probes between
// beats do not model CPU dispatch while the scheduler owns the bus.
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const {proveArmStartupBanks}=require("../crt-resource-audit");
const root=path.resolve(__dirname,"../..");
function fixture(thumb,ewram){
    const rom=Buffer.alloc(0x400), w=(p,v)=>rom.writeUInt32LE(v>>>0,p),h=(p,v)=>rom.writeUInt16LE(v,p);
    const dest=(ewram?0x020002c0:0x03000640),mirror=dest+(ewram?0x80000:0x18000);
    const pool=0x198,donor=0x340,entry=dest|Number(thumb),bytes=thumb?4:8;
    // Single ARM startup writes exact SAD/DAD/CNT; execution crosses through BX.
    const l=(p,r,a)=>w(p,0xe59f0000|(r<<12)|(a-p-8));
    w(0,0xea000036); // ARM entry at e0
    for(const [p,r,k] of [[0xe0,3,0],[0xe4,0,1],[0xe8,1,2],[0xec,2,3],[0xf4,5,4],[0x100,6,5]])l(p,r,pool+4*k);
    w(0xf0,0xe8a30007);w(0xf8,0xe1a0e00f);w(0xfc,0xe12fff15);
    w(0x104,0xe5860000);w(0x108,0xeafffffe);
    [0x040000d4,0x08000000+donor,mirror,(ewram?0x84000000:0x80000000)|bytes/(ewram?4:2),entry,0x020000d0]
        .forEach((v,i)=>w(pool+4*i,v));
    if(thumb){h(donor,0x202a);h(donor+2,0x4770);}
    else{w(donor,0xe3a0002a);w(donor+4,0xe12fff1e);}
    return {rom,dest,mirror,entry,bytes};
}
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-wram-timed-overwrite-"));
try{
    for(const thumb of [false,true])for(const ewram of [false,true]){
        const {rom,dest,mirror,entry,bytes}=fixture(thumb,ewram);
        const plans=proveArmStartupBanks(rom);
        assert.equal(plans.length,1);
        assert.deepEqual(plans[0].entryPoints,[entry]);
        assert.equal(plans[0].dmaDest,mirror);
        const out=path.join(dir,(thumb?"thumb":"arm")+(ewram?"-ewram32":"-iwram16"));fs.mkdirSync(out);
        run(out,rom,dest,mirror,entry,bytes,thumb);
    }
}finally{fs.rmSync(dir,{recursive:true,force:true});}

function run(out,rom,dest,mirror,entry,bytes,thumb){
    const generated=path.join(out,"generated"),classes=path.join(out,"classes"),
        cart=path.join(out,"fixture.gba"),driver=path.join(out,"TimedWrites.java");
    fs.mkdirSync(generated);fs.mkdirSync(classes);fs.writeFileSync(cart,rom);
    execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),cart,"1000","--java-dir",generated,
        "--profile",path.join(root,"tools/profile-empty.json"),"--no-cartridge","--typed-crt"],{cwd:out,stdio:"pipe"});
    fs.unlinkSync(cart);
    fs.writeFileSync(driver,`
package com.gba2apk.game;
final class TimedWrites {
    static final int DEST=${dest}, MIRROR=${mirror}, ENTRY=${entry}, BYTES=${bytes}, W=${thumb?2:4};
    static final int THUMB=${thumb?32:0};
    static Game boot(){
        Game g=new Game(new byte[0]);g.stepFrame(700000);
        if(!Program.NO_CARTRIDGE||g.rw(0x020000d0)!=42||g.rw(0x040000d8)!=MIRROR)
            throw new AssertionError("stock translated guest did not install/call code through DMA3 alias");
        return g;
    }
    static void run(Game g,int pc,boolean valid){
        g.CPSR=0x1f|THUMB;g.R[0]=19;g.R[14]=0x080000e0;g.R[15]=pc&~1;
        try {if(Program.run(g,pc)==0)throw new AssertionError("missed compiled key");}
        catch(IllegalStateException e){
            if(valid||!e.getMessage().contains("todavía no preparada")||g.R[0]!=19||g.R[15]!=(pc&~1))
                throw e;
            return;
        }
        if(!valid||g.R[0]!=(pc==ENTRY?42:19)||g.R[15]!=(pc==ENTRY?DEST+W:0x080000e0))
            throw new AssertionError("stale dispatch or wrong register/continuation result");
    }
    static final int LINE=1232, FRAME=228*LINE, IF=0x04000202;
    static final int SRC=0x030001c0, CTRL=0x040000de;
    static final int FIRST=0x57391b42, SECOND=0x6fd5a786;
    static final boolean EWRAM=(DEST>>>24)==2;
    static java.lang.reflect.Method advance;
    static void eq(int expected,int actual,String label){
        if(expected!=actual)throw new AssertionError(label+": "+Integer.toHexString(actual)+
            " wanted "+Integer.toHexString(expected));
    }
    static void ticks(Game g,int delta)throws Exception{
        if(delta>0)advance.invoke(g,delta);
    }
    static void pair(Game g,boolean first,boolean second){
        run(g,ENTRY,first);run(g,ENTRY+W,second);
    }
    static void transfer(boolean vblank,int width,boolean overlap,boolean cancel,boolean mirrorFallback)throws Exception{
        Game g=boot();
        g.enableExperimentalTimedRamDma();
        g.wh(IF,0x7fff);
        if(width==2){g.wh(SRC,FIRST);g.wh(SRC+2,SECOND);}
        else{g.ww(SRC,FIRST);g.ww(SRC+4,SECOND);}
        int off=overlap?W-width:BYTES;
        int physical=DEST+off, alias=MIRROR+off;
        g.ww(CTRL-10,SRC);g.ww(CTRL-6,mirrorFallback?alias:physical);
        g.ww(CTRL-2,2|((vblank?0xd000:0xe000)|(width==4?0x400:0))<<16);
        int phase=g.cycle%FRAME;
        int edge=vblank?(160*LINE-phase+FRAME)%FRAME:(1006-g.cycle%LINE+LINE)%LINE;
        if(edge==0)throw new AssertionError("fixture armed on trigger edge");
        if(mirrorFallback){
            ticks(g,edge-1);pair(g,true,true);ticks(g,1);
            // The timed experiment deliberately admits canonical RAM only.
            // A DMA targeting an alias takes the existing bulk path.
            sample(g,physical,alias,width,FIRST);
            sample(g,physical+width,alias+width,width,SECOND);
            pair(g,false,false);
            eq(0x800,g.rh(IF)&0x800,"mirror fallback completes at trigger");
            return;
        }
        ticks(g,edge);
        pair(g,true,true);
        eq(0,g.rh(IF)&0x800,"no DMA IRQ at trigger");
        if(cancel)g.wh(CTRL,0);
        // First beat pays setup + IWRAM read + physical destination write.
        // The second beat pays only the same read and write.
        int beat=1+(EWRAM?(width==4?6:3):1);
        ticks(g,3+beat-1);
        pair(g,true,true);
        eq(0,g.rh(IF)&0x800,"no DMA IRQ before first write");
        ticks(g,1);
        if(cancel){
            pair(g,true,true);ticks(g,beat+1);pair(g,true,true);
            eq(0,g.rh(IF)&0x800,"canceled transfer never requests IRQ");
            return;
        }
        sample(g,physical,alias,width,FIRST);
        pair(g,!overlap,true);
        ticks(g,beat-1);
        pair(g,!overlap,true);
        ticks(g,1);
        sample(g,physical+width,alias+width,width,SECOND);
        pair(g,!overlap,!overlap);
        eq(0,g.rh(IF)&0x800,"no IRQ until post-write completion");
        ticks(g,1);
        eq(0x800,g.rh(IF)&0x800,"DMA completion IRQ");
        eq(0,g.rh(CTRL)&0x8000,"one-shot DMA disabled on completion");
    }
    static void sample(Game g,int addr,int mirror,int width,int value){
        int want=width==2?value&65535:value;
        eq(want,width==2?g.rh(addr):g.rw(addr),"canonical beat");
        eq(want,width==2?g.rh(mirror):g.rw(mirror),"mirrored beat");
    }
    public static void main(String[] args)throws Exception{
        advance=Game.class.getDeclaredMethod("advance",int.class);advance.setAccessible(true);
        int checked=0;
        for(boolean vblank:new boolean[]{false,true})for(int width:new int[]{2,4}){
            if(width>W)continue; // a word would touch both Thumb instructions at once
            for(int control=0;control<4;control++){
                transfer(vblank,width,control!=1,control==2,control==3);checked++;
            }
        }
        System.out.println("PASS "+checked+" detached timed WRAM DMA admission scenarios");
    }
}
`);
    const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
    execFileSync("java",["-Xmx380m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...sources(generated),...sources(path.join(root,"java/src/com/gba2apk/game")),driver],{stdio:"inherit"});
    execFileSync("java",["-Xmx96m","-cp",classes,"com.gba2apk.game.TimedWrites"],{stdio:"inherit"});
}

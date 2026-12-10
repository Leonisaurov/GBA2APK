"use strict";
// Compare actual detached emitted dispatch after partial CPU writes, not only
// the bank preparation API. The synthetic installer uses stock DMA3.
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
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-wram-cpu-overwrite-"));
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
        cart=path.join(out,"fixture.gba"),driver=path.join(out,"CpuWrites.java");
    fs.mkdirSync(generated);fs.mkdirSync(classes);fs.writeFileSync(cart,rom);
    execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),cart,"1000","--java-dir",generated,
        "--profile",path.join(root,"tools/profile-empty.json"),"--no-cartridge","--typed-crt"],{cwd:out,stdio:"pipe"});
    fs.unlinkSync(cart);
    fs.writeFileSync(driver,`
package com.gba2apk.game;
final class CpuWrites {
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
    static void write(Game g,int width,int a,int v){
        if(width==1)g.wb(a,v);else if(width==2)g.wh(a,v);else g.ww(a,v);
    }
    public static void main(String[] args){
        int checked=0;
        for(int target=0;target<2;target++)for(int width:new int[]{1,2,4}){
            // Thumb word writes necessarily cover both instructions. Check
            // their overlap independently, not false independence of lanes.
            Game g=boot();
            write(g,width,MIRROR-1,0x77665511);
            write(g,width,MIRROR+BYTES+width-1,0x44332299);
            run(g,ENTRY,true);run(g,ENTRY+W,true);checked+=2;
            write(g,width,MIRROR+target*W+W-1,0x8a5e1c3d);
            run(g,ENTRY+(target*W),false);checked++;
            run(g,ENTRY+((1-target)*W),W!=2||width!=4);checked++;
        }
        System.out.println("PASS "+checked+" detached CPU alias overlap/neighbor dispatch checks");
    }
}
`);
    const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
    execFileSync("java",["-Xmx380m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...sources(generated),...sources(path.join(root,"java/src/com/gba2apk/game")),driver],{stdio:"inherit"});
    execFileSync("java",["-Xmx96m","-cp",classes,"com.gba2apk.game.CpuWrites"],{stdio:"inherit"});
}

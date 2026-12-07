"use strict";

// Test generated guest stores from actual guest code, rather than calling
// Java's bus write helpers. The oracle uses aligned bus byte intervals on
// the physical WRAM bank, independently of the translated dispatch guard.
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync,spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../..");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-guest-wram-store-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
function run(bin,args,cwd){
    try{return execFileSync(bin,args,{cwd,encoding:"utf8",stdio:"pipe"});}
    catch(e){throw Error(bin+" failed:\n"+e.stdout+"\n"+e.stderr);}
}
function fixture(thumb,ewram,mutant,checkpoint){
    const rom=Buffer.alloc(0x600);
    const w=(p,v)=>rom.writeUInt32LE(v>>>0,p);
    const h=(p,v)=>rom.writeUInt16LE(v&65535,p);
    const base=0x08000000, boot=ewram?0x100:0xc0, writer=boot+0x80;
    const pool=writer+0x88, body=pool+0x54, dest=ewram?0x020129d0:0x030036e0;
    const period=ewram?0x40000:0x8000, mirror=dest+5*period, entry=dest+Number(thumb);
    const branch=(p,q,cond=14)=>w(p,(cond<<28)|0xa000000|(((q-p-8)>>2)&0xffffff));
    const b=(p,q)=>h(p,0xe000|(((q-p-4)>>1)&2047));
    const beq=(p,q)=>h(p,0xd000|(((q-p-4)>>1)&255));
    const len=thumb?4:8;
    branch(0,boot);rom[0xb2]=0x96;
    const items=[0x040000d4,base+body,dest,0x84000000|len/4,entry,base+writer+Number(thumb)];
    items.forEach((v,i)=>w(pool+4*i,v));
    for(const [i,r,k] of [[0,3,0],[1,0,1],[2,1,2],[3,2,3],[5,5,4],[8,3,5]]){
        const p=boot+4*i;w(p,0xe59f0000|(r<<12)|(pool+4*k-p-8));
    }
    w(boot+16,0xe8a30007); // STMIA: start DMA3 of code sourced from the real donor
    w(boot+24,0xe3a00013); // sentinel result if original leaf does not execute
    w(boot+28,0xe3a02091); // store value differs from neighboring opcode bytes
    w(boot+36,0xe12fff13);
    if(thumb){
        h(writer,0x2f00);beq(writer+2,writer+24);
        h(writer+4,0x2e01);beq(writer+6,writer+16);
        h(writer+8,0x2e02);beq(writer+10,writer+20);
        h(writer+12,0x6022);b(writer+14,writer+24); // STR r2,[r4]
        h(writer+16,mutant?0x46c0:0x7022);b(writer+18,writer+24); // STRB
        h(writer+20,0x8022);b(writer+22,writer+24); // STRH
        h(writer+24,0xf000);h(writer+26,0xf802); // BL writer+32
        b(writer+28,writer+28);
        h(writer+32,0x4d00|((pool+16-(writer+36))/4));
        h(writer+34,0x4728); // literal-address consuming BX bank
        h(body,0x202a);h(body+2,0x4770);
    }else{
        w(writer,0xe3570000);branch(writer+4,writer+48,0);
        w(writer+8,0xe3560001);branch(writer+12,writer+32,0);
        w(writer+16,0xe3560002);branch(writer+20,writer+40,0);
        w(writer+24,0xe5842000);branch(writer+28,writer+48);
        w(writer+32,mutant?0xe1a00000:0xe5c42000);branch(writer+36,writer+48);
        w(writer+40,0xe1c420b0);branch(writer+44,writer+48);
        w(writer+48,0xe59f5000|(pool+16-writer-56));
        w(writer+52,0xe1a0e00f);w(writer+56,0xe12fff15);
        branch(writer+60,writer+60);
        w(body,0xe3a0002a);w(body+4,0xe12fff1e);
    }
    let idle=thumb?28:60;
    if(checkpoint){
        // Complete the frame before checkpointing. Keep bank discovery
        // independently present in the original guest branch not taken.
        idle=thumb?40:72;
        if(thumb){
            h(writer+24,0x2900); // CMP r1,#0; normal direct call for zero
            h(writer+26,0xd105); // BNE writer+40
            h(writer+28,0xf000);h(writer+30,0xf800); // BL writer+32
            b(writer+idle,writer+idle);
        }else{
            w(writer+48,0xe3510000);
            branch(writer+52,writer+idle,1);
            w(writer+56,0xe59f5000|(pool+16-writer-64));
            w(writer+60,0xe1a0e00f);w(writer+64,0xe12fff15);
            branch(writer+68,writer+idle);branch(writer+idle,writer+idle);
        }
    }
    return {rom,len,dest,mirror,entry,stop:base+writer+idle};
}
function verify(thumb,ewram,mutant=false,checkpoint=false){
    const {rom,len,dest,mirror,entry,stop}=fixture(thumb,ewram,mutant&&!checkpoint,checkpoint);
    const d=fs.mkdtempSync(path.join(tmp,"case-")), cart=path.join(d,"fixture.gba"), gen=path.join(d,"gen"), classes=path.join(d,"classes"), check=path.join(d,"Guest.java");
    fs.writeFileSync(cart,rom);
    run(process.execPath,[path.join(root,"tools/recompiler.js"),cart,"1024",
        "--profile",path.join(root,"tools/profile-empty.json"),"--no-cartridge","--typed-crt","--java-dir",gen],d);
    fs.unlinkSync(cart);
    if(!checkpoint)fs.writeFileSync(check,`package com.gba2apk.game;
final class Guest {
    static final int DEST=${dest}, MIRROR=${mirror}, LEN=${len}, ENTRY=${entry};
    static void eq(String label, int a,int b){
        if(a!=b)throw new AssertionError(label+": "+Integer.toHexString(a)+" != "+Integer.toHexString(b));
    }
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge unexpectedly present");
        int checks=0;
        for(int alias:new int[]{DEST,MIRROR})for(int width:new int[]{1,2,4})
        for(int ofs=-4;ofs<LEN+4;ofs++)for(int allow=0;allow<2;allow++){
            int addr=alias+ofs, lo=ofs&-width, hi=lo+width;
            boolean rejected=allow!=0&&lo<LEN&&hi>0;
            Game g=new Game(new byte[0]);
            g.R[4]=addr;g.R[6]=width;g.R[7]=allow;
            try {
                g.stepFrame(400000);
                if(rejected)throw new AssertionError("stale executable dispatch");
                eq("guest bank return",g.R[0],42);
                eq("guest return destination",g.R[15],${stop});
            } catch(IllegalStateException e){
                if(!rejected||!e.getMessage().contains("todavía no preparada"))throw e;
                eq("stale instruction must not execute",g.R[0],lo<LEN/2?19:42);
                eq("denied entry",g.R[15],(ENTRY&~1)+(lo<LEN/2?0:LEN/2));
            }
            if(allow!=0) {
                // Word and halfword writes align down on the GBA; their
                // low payload byte must reach exactly the physical lane.
                for(int lane=0;lane<width;lane++){
                    int expected=lane==0?0x91:0;
                    eq("canonical written lane",g.rb(DEST+lo+lane)&255,expected);
                    eq("mirror written lane",g.rb(MIRROR+lo+lane)&255,expected);
                }
            }
            checks++;
        }
        System.out.println("PASS "+checks+" detached guest stores");
    }
}`);
    const testPath=name=>path.join(root,"java/tests",name+".java");
    let headless=testPath("Headless");
    if(checkpoint&&mutant){
        const good=fs.readFileSync(headless,"utf8");
        const assign="if(!Modifier.isFinal(f.getModifiers()))f.set(g,v);";
        if(!good.includes(assign))throw Error("checkpoint mutation anchor missing");
        headless=path.join(d,"Headless.java");
        fs.writeFileSync(headless,good.replace(assign,'if(f.getName().equals("preparedIwram"))continue; '+assign));
    }
    const checks=checkpoint?[headless,testPath("WramCheckpointContract")]:[check];
    run(java,["-Xmx360m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),...checks],d);
    const testArgs=checkpoint?["WramCheckpointContract",dest,mirror,entry,len,stop]:["Guest"];
    const result=spawnSync(java,["-Xmx96m","-cp",classes,"com.gba2apk.game."+testArgs[0],...testArgs.slice(1).map(String)],{cwd:d,encoding:"utf8"});
    if(result.error)throw result.error;
    if(mutant&&checkpoint){
        if(result.status!==1||!result.stderr.includes("AssertionError: restored invalidation image changed"))
            throw Error("checkpoint mutant not rejected on stale proof: "+result.stderr);
    }else if(mutant){
        if(result.status!==1||!(result.stderr.includes("AssertionError: canonical written lane")||result.stderr.includes("AssertionError: stale executable dispatch")))
            throw Error("mutant not rejected for store behavior: "+result.stderr);
    }else if(result.status!==0)throw Error(result.stderr);
    else process.stdout.write(result.stdout);
}
try{
    const checkpoint=process.argv.includes("--checkpoint");
    for(const thumb of [false,true])for(const ewram of [false,true])verify(thumb,ewram,false,checkpoint);
    verify(true,true,true,checkpoint);
    console.log(checkpoint?"One restore mutation retaining the stale executable map rejected.":
        "One guest STRB-to-NOP mutation rejected.");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}

"use strict";

// Original ARM/Thumb SWI instructions. Cartridge backing is removed before
// Java executes; a multiboot destination without translated code is reported.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java",B=0x08000000;
function run(cmd,args){
    const r=spawnSync(cmd,cmd===java?["-XX:-UsePerfData",...args]:args,{cwd:root,timeout:45000,encoding:"utf8"});
    if(r.error)throw r.error;
    assert.equal(r.status,0,r.stdout+r.stderr);return r.stdout.trim();
}
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-soft-reset-flow-"));
const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));

function geometry(id){
    const fixture=Buffer.alloc(0x600,255),entry=id?0x134:0xc0,seeds=[],sites=[];
    fixture[0xb2]=0x96;
    const w=(a,n)=>fixture.writeUInt32LE(n>>>0,a),h=(a,n)=>fixture.writeUInt16LE(n,a);
    w(0,0xea000000|((entry-8)>>2));
    [0xe3a0705a,0xef030000,0xeafffffe].forEach((n,i)=>w(entry+4*i,n));
    for(const [index,condition,service] of [[0,14,0],[1,0,0],[2,1,0],[3,14,1]]) {
        const at=(id?0x250:0x1a0)+0x18*index;
        // The ARM7 BIOS selects the service from imm24 bits 16..23.
        [condition<<28|0x0f000000|(service<<16)|0xcafe,0xe3a07027,0xef030000,0xeafffffe]
            .forEach((n,i)=>w(at+4*i,n));
        seeds.push(B+at);sites.push(at);
    }
    for(const [index,service] of [[0,0],[1,1]]) {
        const at=(id?0x3b2:0x3a4)+0x22*index;
        [0xdf00|service,0x2727,0xdf03,0xe7fe].forEach((n,i)=>h(at+2*i,n));
        seeds.push(B+at+1);sites.push(at);
    }
    const dir=fs.mkdtempSync(path.join(tmp,"layout-")),cart=path.join(dir,"fixture.gba"),
        gen=path.join(dir,"gen"),cls=path.join(dir,"classes"),profile=path.join(dir,"profile.json"),
        probe=path.join(dir,"SoftResetFlow.java");
    fs.writeFileSync(cart,fixture);fs.writeFileSync(profile,JSON.stringify({seeds,relocations:[]}));
    run(process.execPath,["tools/recompiler.js",cart,"80","--profile",profile,
        "--java-dir",gen,"--no-cartridge"]);
    fs.unlinkSync(cart);
    const keys=new Set();
    for(const file of sources(gen))if(path.basename(file).startsWith("JavaBlock")){
        const body=fs.readFileSync(file,"utf8");
        for(const hit of body.matchAll(/case 0x([0-9a-f]+): f[0-9]+\(g\)/g))keys.add(parseInt(hit[1],16));
    }
    for(const [f,at] of sites.entries()){
        const expected=f!==0&&f!==4,bits=f>=4?1:0,width=bits?2:4;
        assert.equal(keys.has((B+at+width)|bits),expected,"a sequential key must exist only if a path returns");
    }
    fs.writeFileSync(probe,`
package com.gba2apk.game;

final class SoftResetFlow {
    static final int[] SITES={${sites.map(at=>B+at).join(",")}};
    static void check(boolean yes,String why){if(!yes)throw new AssertionError(why);}
    static void test(int form,boolean z,boolean multi) {
        final int source=SITES[form],mode=form>=4?32:0;
        final boolean taken=form==0||form==1&&z||form==2&&!z||form==4;
        final int next=taken?(multi?0x02000000:Program.ENTRY):source+(form>=4?2:4);
        String label="geometry ${id} form="+form+" z="+z+" multiboot="+multi;
        Game g=new Game(new byte[0]);
        // SoftReset consults this flag before clearing the BIOS-owned tail.
        g.wb(0x03007ffa,multi?1:0);g.wb(0x03007fe0,0x55);
        g.R[15]=source;g.CPSR=0xdf|mode|(z?0x40000000:0);g.R[0]=0;
        g.R[6]=0x7921;g.R[14]=0x01234567;
        int[] keys={0,0}, count={0};
        g.blockObserver=key->{if(count[0]<keys.length)keys[count[0]]=key;count[0]++;};
        try{
            g.stepLogicFrame(64);
            check(!taken||!multi,label+" accepted uncompiled multiboot address");
        }catch(IllegalStateException ex){
            check(taken&&multi&&ex.getMessage().contains("PC=2000000 modo=ARM"),label+" "+ex.getMessage());
        }
        check(count[0]>=2&&keys[0]==(source|(mode>>5))&&keys[1]==(next|(taken?0:mode>>5)),
            label+" wrong successor key "+Integer.toHexString(keys[1]));
        int expectedR7=taken?(multi?0:0x5a):0x27;
        check(g.R[7]==expectedR7,label+" false fallthrough executed");
        check((g.CPSR&32)==(taken?0:mode),label+" wrong successor ISA");
        check(g.R[6]==(taken?0:0x7921)&&g.R[14]==(taken?0:0x01234567),label+" incorrect reset side effects");
        check(g.rb(0x03007fe0)==(taken?0:0x55),label+" BIOS reset range changed");
    }
    public static void main(String[] args) {
        check(Program.NO_CARTRIDGE,"must be detached");
        for(int form=0;form<SITES.length;form++)for(boolean z:new boolean[]{false,true})
            for(boolean multi:new boolean[]{false,true})test(form,z,multi);
    }
}
`);
    run(java,["-Xmx240m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
        "-d",cls,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),probe]);
    run(java,["-Xmx80m","-cp",cls,"com.gba2apk.game.SoftResetFlow"]);
}
try{
    geometry(0);geometry(1);
    console.log("PASS 48 detached SoftReset transfer, skipped predicate, and normal SWI continuation cases");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}

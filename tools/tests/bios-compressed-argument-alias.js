"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process"),visual=require("../bios-visual-lowering");
const root=path.resolve(__dirname,"../.."),ROM=0x08000000;
function fixture(thumb,off,service,kind){
    const start=0x180+off,pool=start+0x40,source=kind==="overlap"?pool-8:kind==="truncated"?0x6f8+off:0x400+off;
    const dest=thumb?0x02012400:0x03004300, rom=Buffer.alloc(0x700+off,0xff);
    const w=(a,v)=>rom.writeUInt32LE(v>>>0,a),h=(a,v)=>rom.writeUInt16LE(v,a);
    w(0,0xea00002e);rom[0xb2]=0x96;w(0xc0,0xe59fc000);w(0xc4,0xe12fff1c);w(0xc8,ROM+start+Number(thumb));
    let site,flags=null;
    if(thumb){
        h(start,0x4d00|((pool+4-((start+4)&~3))>>2));
        h(start+2,0x4e00|((pool-((start+6)&~3))>>2));
        h(start+4,0x0030); // LSLS r0,r6,#0
        h(start+6,kind==="shift"?0x0069:0x0029); // LSLS r1,r5,#0 (negative: #1)
        site=start+8;h(site,0xdf00|service);h(site+2,0xe7fe);
    }else{
        w(start,0xe59f5000|(pool-start-8));w(start+4,0xe59f6000|(pool+4-start-12));
        if(kind==="flag-math"){
            w(start+8,0xe2950c01); // ADDS r0,r5,#0x100 (rotated immediate)
            w(start+12,0xe2561040); // SUBS r1,r6,#0x40
            flags=0x20000000; // positive result, carry/no borrow, no overflow
        }else{
            const ins=kind==="flag-move"?0xe1b00005:
                kind==="conditional"?0x01b00005:kind==="arm-shift"?0xe1b00085:
                kind==="arm-pc"?0xe1b0f005:0xe1a00005;
            w(start+8,0xe1a01006);w(start+12,ins);
            if(kind==="flag-move")flags=0x30000000; // positive, C and V unchanged
        }
        site=start+16;w(site,0xef000000|(service<<16));w(site+4,0xeafffffe);
    }
    w(pool,ROM+source-(kind==="flag-math"?0x100:0));w(pool+4,dest+(kind==="flag-math"?0x40:0));
    if(service===0x14){
        const bytes=kind==="overlap"?[0x30,5,0,0,4,0x31,0x42,0x53]:
            kind==="malformed"?[0x30,5,0,0,0x83,0x6a]:[0x30,5,0,0,0x80,0x6a,1,0x12,0xb4];
        Buffer.from(bytes).copy(rom,source);
    }else{
        const tree=kind==="malformed"?0xc1:0xc0;
        Buffer.from([0x24,4,0,0,1,tree,3,12]).copy(rom,source);
        if(kind!=="truncated"&&kind!=="overlap")w(source+8,0x69000000);
    }
    // Nonzero result after reading all eight symbols; the first is low nibble.
    const words=service===0x14?[0x126a6a6a,0x000000b4]:[0xc33c3cc3];
    return {rom,thumb,site,service,source,dest,words,flags,extent:service===0x14?9:12};
}
for(const [thumb,off] of [[false,0],[true,0x84]])for(const service of [0x13,0x14]){
    const f=fixture(thumb,off,service),plan=visual.inspect(f.rom,f.site,thumb);
    assert.equal(plan?.sourceEnd,ROM+f.source+f.extent,`valid ${thumb} ${service}`);
    assert.equal(plan?.destEnd,f.dest+f.words.length*4);
    for(const kind of ["overlap","truncated","malformed",...(thumb?["shift"]:[])]){
        const x=fixture(thumb,off,service,kind);
        assert.equal(visual.inspect(x.rom,x.site,thumb),null,kind);
    }
    if(process.argv.includes("--jvm")){run(f,true);run(fixture(thumb,off,service,"malformed"),false);}
}
console.log("ARM and relocated Thumb aliases: exact RLE/Huffman output and bounds; malformed, truncated, data/pool overlap and non-copy shift refused.");

for(const [offset,kind] of [[0x140,"flag-math"],[0x28,"flag-move"]])for(const service of [0x13,0x14]){
    const f=fixture(false,offset,service,kind),p=visual.inspect(f.rom,f.site,false);
    assert.equal(p?.source,ROM+f.source,kind);
    assert.equal(p?.sourceEnd,ROM+f.source+f.extent,kind);
    assert.equal(p?.destEnd,f.dest+4*f.words.length,kind);
    if(process.argv.includes("--jvm"))run(f,true);
}
for(const kind of ["conditional","arm-shift","arm-pc"])for(const service of [0x13,0x14]){
    const f=fixture(false,0xa4,service,kind);
    assert.equal(visual.inspect(f.rom,f.site,false),null,kind);
}
console.log("Relocated ARM MOVS and rotated ADDS/SUBS preserve resource identity and flags; predicated, shifted and PC forms refused.");

function run(f,valid){
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-bios-argument-alias-"));
    try{
        const rom=path.join(tmp,"fixture.gba"),gen=path.join(tmp,"gen"),classes=path.join(tmp,"classes");
        fs.mkdirSync(gen);fs.mkdirSync(classes);fs.writeFileSync(rom,f.rom);
        execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),rom,"72","--java-dir",gen,
            "--profile",path.join(root,"tools/profile-empty.json"),"--no-cartridge","--bios-visual"],{cwd:tmp,stdio:"pipe"});
        fs.unlinkSync(rom);
        const driver=path.join(tmp,"Check.java");
        fs.writeFileSync(driver,`
package com.gba2apk.game;
final class Check {
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("with ROM");
        Game g=new Game(new byte[0]);int dest=${f.dest};
        g.ww(dest-4,0x5627abcd);g.ww(dest+${f.words.length*4},0xabcd5627);
        for(int i=0;i<${f.words.length};i++)g.ww(dest+4*i,-1);
        g.R[3]=0x5eed;
        ${f.flags===null?"":"g.CPSR|=0xf0000000;"}
        ${valid?"g.stepFrame(700000);":`try { g.stepFrame(700000); }
        catch(IllegalStateException e){
            for(int i=0;i<${f.words.length};i++)if(g.rw(dest+4*i)!=-1)
                throw new AssertionError("rejected input modified destination");
            if(!e.getMessage().contains("lectura de cartucho no traducida")||
                    g.rw(dest-4)!=0x5627abcd||g.rw(dest+${f.words.length*4})!=0xabcd5627||
                    g.R[0]!=${ROM+f.source}||g.R[1]!=dest||g.R[3]!=0x5eed)throw e;
            return;
        }`}

        if(${f.flags!==null}&&(g.CPSR & 0xf0000000)!=${f.flags??0})throw new AssertionError("ARM flags: "+Integer.toHexString(g.CPSR));
        int[] expected={${f.words.map(w=>"0x"+w.toString(16)).join(",")}};
        for(int i=0;i<expected.length;i++)if(g.rw(dest+4*i)!=expected[i])
            throw new AssertionError("decoded word "+i+" = "+Integer.toHexString(g.rw(dest+4*i)));
        if(g.rw(dest-4)!=0x5627abcd||g.rw(dest+expected.length*4)!=0xabcd5627||
                g.R[0]!=${ROM+f.source+f.extent}||g.R[1]!=dest+expected.length*4||g.R[3]!=0x5eed)
            throw new AssertionError("extent or unaffected state changed");
    }
}
`);
        const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
        const inputs=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
        execFileSync(java,["-Xmx380m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",classes,...inputs(gen),...inputs(path.join(root,"java/src/com/gba2apk/game")),driver],{stdio:"inherit"});
        execFileSync(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.Check"],{stdio:"inherit"});
    }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}

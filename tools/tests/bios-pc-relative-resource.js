"use strict";

const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process"),visual=require("../bios-visual-lowering");
const root=path.resolve(__dirname,"../.."),BASE=0x08000000,DST=0x02012720;

function fixture(mode,variant){
    const thumb=mode.startsWith("thumb"),width=thumb?2:4;
    const p={thumbEven:0x180,thumbHalf:0x222,armPlus:0x340,armMinus:0x410}[mode];
    const site=p+3*width,pool=(p+0x28)&~3;
    const pc=thumb?(p+4)&~3:p+8;
    const source=pc+(mode==="armMinus"?-0x90:0x100);
    const rom=Buffer.alloc(0x800,0xff);
    const h=(i,v)=>rom.writeUInt16LE(v,i),w=(i,v)=>rom.writeUInt32LE(v>>>0,i);
    w(0,0xea00002e);rom[0xb2]=0x96;
    // The ARM header jump sets a nonowned source candidate then interworks.
    w(0xc0,0xe59f5004);w(0xc4,0xe59fc004);w(0xc8,0xe12fff1c);
    const alternate=BASE+0x750;
    w(0xcc,alternate);w(0xd0,BASE+p+Number(thumb)+(variant==="bypass"?width:0));
    if(thumb){
        h(p,(variant==="stack"?0xac00:0xa400)|((source-pc)>>2)); // ADR r4, or ADD r4,SP negative
        h(p+2,0x4900|((pool-((p+6)&~3))>>2)); // LDR r1,destination
        h(p+4,0x4620); // MOV r0,r4
        // In the bypass fixture root preloads r4 rather than r5.
        if(variant==="bypass")w(0xc0,0xe59f4004);
        h(site,0xdf14);h(site+2,0xe7fe);
    }else{
        w(p,variant==="conditional"?0x028f5c01:variant==="flagged"?0xe29f5c01:
            mode==="armMinus"?0xe24f5090:0xe28f5c01); // rotated immediate +0x100
        w(p+4,0xe59f1000|(pool-p-12));w(p+8,0xe1a00005);
        w(site,0xef140000);w(site+4,0xeafffffe);
    }
    w(pool,DST);
    // Three repeated bytes followed by two literals. RLE pads output to four-byte alignment.
    Buffer.from([0x30,5,0,0,0x80,0x63,1,0x29,0xb1]).copy(rom,source);
    return {rom,thumb,site,source,alternate,variant};
}

for(const mode of ["thumbEven","thumbHalf","armPlus","armMinus"]){
    const f=fixture(mode),p=visual.inspect(f.rom,f.site,f.thumb);
    assert.equal(p?.source,BASE+f.source,mode);
    assert.equal(p?.sourceEnd,BASE+f.source+9,mode);
    assert.equal(p?.destEnd,DST+8,mode);
    for(const kind of f.thumb?["stack"]:["conditional","flagged"]){
        const n=fixture(mode,kind);
        assert.equal(visual.inspect(n.rom,n.site,n.thumb),null,mode+" "+kind);
    }
    if(process.argv.includes("--jvm"))run(f);
}
for(const mode of ["thumbHalf","armMinus"]){
    const f=fixture(mode,"bypass");
    // Lexical shape alone recognizes the omitted ADR. The generated live
    // guard must refuse another entry whose actual source does not match.
    assert(visual.inspect(f.rom,f.site,f.thumb));
    if(process.argv.includes("--jvm"))run(f);
}
{
    const rom=Buffer.alloc(0x300),p=0x180,w=(a,v)=>rom.writeUInt32LE(v>>>0,a);
    // Header at p-4 begins a valid 13-byte literal run (opcode low byte
    // 0x0c), whose compressed interval overlaps the executed ADR.
    w(p-4,0x00000d30);w(p,0xe24f500c);w(p+4,0xe59f101c);
    w(p+8,0xe1a00005);w(p+12,0xef140000);w(p+40,DST);
    assert.equal(visual.inspect(rom,p+12,false),null);
    rom.copy(rom,0x288,p-4,p+14);
    w(p,0xe28f5c01); // same stream, at disjoint PC+8+0x100
    assert.equal(visual.inspect(rom,p+12,false)?.sourceEnd,BASE+0x288+18);
}
{
    const rom=Buffer.alloc(0x400),p=0x200,source=p+0x80,other=source+0x40;
    const w=(a,v)=>rom.writeUInt32LE(v>>>0,a),h=(a,v)=>rom.writeUInt16LE(v,a);
    h(p,0xa400|((source-p-4)>>2));h(p+2,0x4900|((source+4-p-4)>>2));
    h(p+4,0x4620);h(p+6,0xdf14);w(source,0x00002130);w(source+4,DST);
    // DST's low byte 0x20 is the 33-byte RLE literal count. It remains
    // valid with a separate destination pool, not with a consumed alias.
    assert.equal(visual.inspect(rom,p+6,true),null);
    h(p+2,0x4900|((other-p-4)>>2));w(other,DST);
    assert.equal(visual.inspect(rom,p+6,true)?.sourceEnd,BASE+source+38);
}
function shiftedFixture(two,variant){
    const p=two?0x282:0x180,pool=(p+0x44)&~3,source=(p+0x110)&~3,rom=Buffer.alloc(0x700,0xff);
    const h=(a,v)=>rom.writeUInt16LE(v,a),w=(a,v)=>rom.writeUInt32LE(v>>>0,a);
    w(0,0xea00002e);rom[0xb2]=0x96;
    w(0xc0,0xe59f5004);w(0xc4,0xe59fc004);w(0xc8,0xe12fff1c);
    // Bypass the constant producer; the old guard must reject even though
    // all later shifts and the SWI still execute normally.
    w(0xcc,two?0x76543210:3);w(0xd0,BASE+p+(variant==="bypass"?(two?4:2):0)+1);
    const words=two?[0x4d00|((pool-((p+4)&~3))>>2),variant==="bad-shift"?0x1029:0x0829,
        0x3102,0x0609]:[variant==="unknown"?0x46c0:0x2502,0x0629];
    if(variant==="reg-shift")words[1]=0x40a9;
    words.push(0x3120);
    const adr=p+2*words.length;
    words.push(0xa000|((source-((adr+4)&~3))>>2));
    const site=p+2*words.length;
    words.push(0xdf14,0xe7fe);words.forEach((op,i)=>h(p+2*i,op));
    w(pool,0x80000012);
    Buffer.from([0x30,5,0,0,0x80,0x63,1,0x29,0xb1]).copy(rom,source);
    return {rom,thumb:true,source,site,variant,dest:0x02000020,dstGuard:true};
}
for(const two of [false,true]){
    for(const variant of ["valid","bypass"]){
        const f=shiftedFixture(two,variant),proof=visual.inspect(f.rom,f.site,true);
        assert.equal(proof?.source,BASE+f.source);assert.equal(proof?.dest,f.dest);
        if(process.argv.includes("--jvm"))run(f);
    }
    for(const variant of two?["bad-shift","reg-shift"]:["unknown","reg-shift"]){
        const f=shiftedFixture(two,variant);assert.equal(visual.inspect(f.rom,f.site,true),null,variant);
    }
}
console.log("PC-relative RLE owner: four relocated ARM/Thumb ADR plans, stack/predicate/flags/code or pool overlap refused; two old and two shift-based live alternate entries; two new shift layouts.");

function run(f){
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-pc-relative-resource-"));
    try{
        const image=path.join(tmp,"test.gba"),gen=path.join(tmp,"gen"),classes=path.join(tmp,"classes");
        fs.mkdirSync(gen);fs.mkdirSync(classes);fs.writeFileSync(image,f.rom);
        execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),image,"80","--java-dir",gen,
            "--profile",path.join(root,"tools/profile-empty.json"),"--no-cartridge","--bios-visual"],{cwd:tmp,stdio:"pipe"});
        fs.unlinkSync(image);
        const driver=path.join(tmp,"Check.java");
        fs.writeFileSync(driver,`
package com.gba2apk.game;
final class Check {
    public static void main(String[] argv) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError();
        Game g=new Game(new byte[0]);int p=${f.dest??DST};
        g.ww(p-4,0x174263ab);g.ww(p,0xcafebabe);g.ww(p+4,0xcafebabe);g.ww(p+8,0xfa3107ac);
        ${f.variant==="bypass"?`${f.dstGuard?"g.R[1]=1;":""}
        try {
            g.stepFrame(700000);
            throw new AssertionError("wrong live source accepted");
        }catch(IllegalStateException e){
            if(!e.getMessage().contains("transferencia BIOS no pertenece al recurso traducido")||
                ${f.dstGuard?"g.R[1]==p":`g.R[0]!=${f.alternate}`})throw e;
        }`:`g.stepFrame(700000);
        if(g.R[0]!=${BASE+f.source+9}||g.R[1]!=p+8)throw new AssertionError("progress");`}
        if(g.rw(p)!=${f.variant==="bypass"?"0xcafebabe":"0x29636363"}||
           g.rw(p+4)!=${f.variant==="bypass"?"0xcafebabe":"0xb1"}||
           g.rw(p-4)!=0x174263ab||g.rw(p+8)!=0xfa3107ac)throw new AssertionError("owned bytes/neighbors");
    }
}
`);
        const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
        const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
        execFileSync(java,["-Xmx350m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",classes,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),driver],
            {stdio:"inherit"});
        execFileSync(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.Check"],{stdio:"inherit"});
    }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}

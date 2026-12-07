"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process"),visual=require("../bios-visual-lowering");
const root=path.resolve(__dirname,"../.."),ROM=0x08000000,DST=0x02000020;
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
function fixture(second,kind="valid",mixed=false){
    const rom=Buffer.alloc(0x780,0xff),p=mixed?(second?0x380:0x220):second?0x320:0x1c0,
        source=mixed?(second?0x640:0x500):second?0x580:0x4a0,pool=p+0x48;
    const w=(i,v)=>rom.writeUInt32LE(v>>>0,i);
    const op=second?0xe3f01000:mixed?0xe3a05402:0xe3a01402; // MVNS #0 or MOV #0x02000000.
    const words=[kind==="conditional"?op&0x0fffffff:kind==="reserved"?op|0x10000:op];
    if(mixed){
        if(second){
            // AND r6,r1,#0x02000000; ORR r1,r6,#0x3f; BIC r1,r1,#0x1f.
            words.push(0xe2016402,0xe386103f,0xe3c1101f);
        }else{
            // ORR r1,r5,#0x2f; ADD r1,r1,#1; EOR r1,r1,#0x10. Order matters.
            words.push(0xe385102f,0xe2811001,0xe2211010);
        }
        if(kind==="logical-predicate")words[1]&=0x0fffffff;
        if(kind==="logical-sp")words[1]=(words[1]&0xfff0ffff)|0x000d0000;
        if(kind==="logical-reg")words[1]&=~0x02000000;
    }else{
        if(second)words.push(0xe2811402); // 0xffffffff + 0x02000000 (modulo 2^32).
        words.push(second?0xe2811021:0xe2811020); // ADD to nonzero guarded address.
    }
    const load=p+4*words.length;
    words.push(0xe59f0000|(pool-load-8)); // LDR r0,source.
    const site=p+4*words.length;
    words.push(0xef140000,0xeafffffe);
    words.forEach((v,i)=>w(p+4*i,v));
    const entry=kind==="bypass"?load:p;
    w(0,0xea000000|((entry-8)>>2));rom[0xb2]=0x96;
    w(pool,ROM+source);
    Buffer.from([0x30,5,0,0,0x80,0x63,1,0x29,0xb1]).copy(rom,source);
    return {rom,site,source,kind,second};
}
function testJvm(f){
    const work=fs.mkdtempSync(path.join(os.tmpdir(),"gba-bios-arm-imm-"));
    try{
        const cart=path.join(work,"fixture.gba"),gen=path.join(work,"gen"),classes=path.join(work,"classes");
        fs.writeFileSync(cart,f.rom);fs.mkdirSync(gen);fs.mkdirSync(classes);
        execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),cart,"80","--java-dir",gen,
            "--profile",path.join(root,"tools/profile-empty.json"),"--no-cartridge","--bios-visual"],{cwd:work,stdio:"pipe"});
        fs.unlinkSync(cart);
        const check=path.join(work,"ImmediateResource.java");
        fs.writeFileSync(check,`
package com.gba2apk.game;
final class ImmediateResource {
  public static void main(String[] args) {
    if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
    Game g=new Game(new byte[0]);int d=${DST};
    g.ww(d-4,0x12345678);g.ww(d,0xcafebabe);g.ww(d+4,0x76543210);g.ww(d+8,0xcba98764);
    ${f.kind==="bypass"?`g.R[1]=d+0x40;
    try{g.stepFrame(700000);throw new AssertionError("accepted unowned live destination");}
    catch(IllegalStateException e){if(!e.getMessage().contains("transferencia BIOS no pertenece al recurso traducido")&&!e.getMessage().contains("lectura de cartucho no traducida"))throw e;}
    if(g.rw(d)!=0xcafebabe||g.rw(d+4)!=0x76543210||g.rw(d+0x40)!=0)throw new AssertionError("rejected destination wrote");`:`
    g.stepFrame(700000);
    if((g.CPSR<0)!=${f.second})throw new AssertionError("original MOV/MVNS flag semantics");
    if(g.R[0]!=${ROM+f.source+9}||g.R[1]!=d+8||g.rw(d)!=0x29636363||g.rw(d+4)!=0xb1)
       throw new AssertionError("exact BIOS resource effect");`}
    if(g.rw(d-4)!=0x12345678||g.rw(d+8)!=0xcba98764)throw new AssertionError("clobbered adjacent data");
  }
}`);
        const list=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
        execFileSync(java,["-Xmx350m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8","-d",classes,
            ...list(gen),...list(path.join(root,"java/src/com/gba2apk/game")),check],{stdio:"pipe"});
        execFileSync(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.ImmediateResource"],{stdio:"inherit"});
    }finally{fs.rmSync(work,{recursive:true,force:true});}
}
for(const second of [false,true]){
    for(const kind of ["conditional","reserved"]){
        const f=fixture(second,kind);assert.equal(visual.inspect(f.rom,f.site,false),null);
    }
    for(const kind of ["valid","bypass"]){
        const f=fixture(second,kind),p=visual.inspect(f.rom,f.site,false);
        assert.equal(p?.source,ROM+f.source);assert.equal(p?.destEnd,DST+8);
        if(process.argv.includes("--jvm"))testJvm(f);
    }
}
for(const second of [false,true]){
    for(const kind of ["logical-predicate","logical-sp","logical-reg"]){
        const f=fixture(second,kind,true);assert.equal(visual.inspect(f.rom,f.site,false),null,kind);
    }
    for(const kind of ["valid","bypass"]){
        const f=fixture(second,kind,true),p=visual.inspect(f.rom,f.site,false);
        assert.equal(p?.source,ROM+f.source);assert.equal(p?.dest,DST);assert.equal(p?.destEnd,DST+8);
        if(process.argv.includes("--jvm"))testJvm(f);
    }
}
console.log("PASS ARM BIOS immediate producer: four relocated MOV/MVNS and logical layouts, ten static and four live guard controls");

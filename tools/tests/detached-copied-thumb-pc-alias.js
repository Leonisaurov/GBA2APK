"use strict";
// Cold CpuSet installation; a Thumb MOV copies PC into the register consumed by BX.
// Optional stock mGBA oracle: copied-thumb-shifted-add-pc-mgba.c
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process"),{classify,installable}=require("../cpuset-bank-audit");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-copied-thumb-pc-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java",
    oracle=process.argv[2]&&path.resolve(process.argv[2]),ROM=0x08000000;
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:90000,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const hex=n=>(n>>>0).toString(16).padStart(8,"0");
function fixture(id,copy,wrapper,start,dst){
    const rom=Buffer.alloc(0x40100,255),h=(p,x)=>rom.writeUInt16LE(x,p),w=(p,x)=>rom.writeUInt32LE(x>>>0,p);
    const producer=id?8:0,site=producer+2,target=producer+4,reg=id?3:8,
        mark=0x66+id,ret=copy+14;
    let pool=copy+24;
    const literal=(p,rd,x)=>{h(p,0x4800|rd<<8|((pool-((p+4)&~3))>>2));w(pool,x);pool+=4;};
    const branch=(at,to)=>0xea000000|((to-at-8)>>2&0xffffff);
    w(0,branch(0,0xc0));rom[0xb2]=0x96;
    w(0xc0,0xe59f0000);w(0xc4,0xe12fff10);w(0xc8,ROM+copy-11);
    literal(copy-12,0,ROM+start+1);
    h(copy-10,0x2102);h(copy-8,0x4249);h(copy-6,0x4008);
    literal(copy-4,1,dst);literal(copy-2,2,0x04000010);
    const d=wrapper-copy-4;
    h(copy,0xf000|(d>>12&2047));h(copy+2,0xf800|(d>>1&2047));
    literal(copy+4,3,ROM+ret+1);h(copy+6,0x469e);literal(copy+8,4,dst+1);
    h(copy+10,0x2001);h(copy+12,0x4720);h(ret,0x2749);h(ret+2,0xe7fe);
    h(wrapper,0xdf0b);h(wrapper+2,0x4770);
    rom.fill(0xff,start,start+64);
    if(id)h(start,0xe002); // B +8
    h(start+producer,0x4678|(reg&7)|((reg&8)<<4));h(start+site,0x4700|reg<<3);
    w(start+target,0xe3a00000|mark);w(start+target+4,0xe12fff1e);
    return {rom,site,target,mark,start,dst,reg,producer};
}
const probe=`
package com.gba2apk.game;
final class CopiedThumbPcAliasProbe {
    public static void main(String[] a){
        int base=Integer.parseUnsignedInt(a[0],16),target=Integer.parseUnsignedInt(a[1],16),
            reg=Integer.parseInt(a[2]);
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not a detached Java build");
        g.stepFrame(700000);
        if(g.R[7]!=0x49||g.R[reg]!=base+target)throw new AssertionError("wrong installed return or real PC value");
        g.requireStartupCode(base+target,4);
        System.out.printf("%08x %08x %08x %08x%n",g.R[0],g.R[3],g.R[4],g.CPSR&0xf000003f);
        int site=base+target-2;
        g.CPSR=0x3f;g.R[15]=site;g.R[reg]=(base+target)|1;
        boolean refused=false;
        try{Program.run(g,site|1);}catch(IllegalStateException ex){refused=ex.getMessage().contains("destino de llamada RAM");}
        if(!refused||g.R[15]!=site||g.CPSR!=0x3f)throw new AssertionError("runtime alias changed PC or ISA");

    }
}
`;
try{
    const check=path.join(tmp,"CopiedThumbPcAliasProbe.java");fs.writeFileSync(check,probe);
    for(const loc of [[0,0x220,0x340,0x400,0x03002100],[1,0x280,0x200,0x580,0x03002c00]]){
        const f=fixture(...loc),bank={source:ROM+f.start,dest:f.dst,bytes:64,entryPoints:[f.dst|1]},
            p=installable(f.rom);
        assert.equal(p.length,1,"only the proved bank is admitted");
        assert.equal(p[0].dest,f.dst);
        assert(p[0].instructions.some(x=>x.offset===f.target&&!x.thumb));
        assert.deepEqual(p[0].stateChanges,[f.dst+f.site]);
        assert.deepEqual(p[0].guardedCalls,[{offset:f.site,reg:f.reg,target:f.dst+f.target}]);
        const mutate=(off,word)=>{const image=Buffer.from(f.rom);image.writeUInt32LE(word>>>0,f.start+off);return image;};
        for(const image of [mutate(f.producer,0x47004678|(f.reg&7)|((f.reg&8)<<4)), // branch with a different register
                            mutate(f.producer,0x470046c0)]){ // no producer
            assert(classify(image,bank,true).findings.length);
            assert.equal(installable(image).length,0);
        }
        const otherPhase=Buffer.from(f.rom);
        otherPhase.writeUInt16LE(0x46c0,f.start+f.producer);
        otherPhase.writeUInt16LE(0x4678|(f.reg&7)|((f.reg&8)<<4),f.start+f.site);
        otherPhase.writeUInt16LE(0x4700|f.reg<<3,f.start+f.target);
        assert(classify(otherPhase,bank,true).findings.includes("control Thumb apunta a su propio puente"));
        const branchOff=56,intruder=Buffer.from(f.rom);
        intruder.writeUInt16LE(0xe000|(((f.site-branchOff-4)>>1)&2047),f.start+branchOff);
        for(const roots of [[f.dst|1,(f.dst+branchOff)|1],[(f.dst+branchOff)|1,f.dst|1]])
            assert(classify(intruder,{...bank,entryPoints:roots},true).findings.length);
        const dataUser=48,data=mutate(dataUser,0xe51f2000|(dataUser+8-f.target));
        data.writeUInt32LE(0xe12fff1e,f.start+dataUser+4);
        for(const roots of [[f.dst|1,f.dst+dataUser],[f.dst+dataUser,f.dst|1]])
            assert(classify(data,{...bank,entryPoints:roots},true).findings.some(s=>s.includes("solapa")||s.includes("incompatibles")));
        const d=fs.mkdtempSync(path.join(tmp,"case-")),cart=path.join(d,"fixture.gba"),
            gen=path.join(d,"gen"),classes=path.join(d,"classes");
        fs.writeFileSync(cart,f.rom);
        run(process.execPath,["tools/recompiler.js",cart,"180","--java-dir",gen,"--profile","tools/profile-empty.json",
            "--no-cartridge","--irq-bootstrap","--audit",path.join(d,"audit.json")]);
        const native=oracle?run(oracle,[cart,hex(f.dst+f.target)]):null;
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),check]);
        const result=run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.CopiedThumbPcAliasProbe",hex(f.dst),hex(f.target),String(f.reg)]);
        const expected=[f.mark,f.reg===3?f.dst+f.target:ROM+loc[1]+15,f.dst+1,0x3f].map(hex).join(" ");
        assert.equal(result,expected,"detached "+hex(f.dst));
        if(oracle)assert.equal(native,expected,"native "+hex(f.dst));
    }
    console.log("PASS 2 cold installed Thumb PC-alias transfers in Java; 14 structural and 2 live refusals"+(oracle?"; 2 native mGBA installs matched":""));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}

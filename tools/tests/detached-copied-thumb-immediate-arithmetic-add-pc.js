"use strict";
// End-to-end CpuSet discovery, RAM install, and dispatch using a two-instruction
// arithmetic displacement, with optional stock mGBA oracle built from
// copied-thumb-shifted-add-pc-mgba.c (same register-based witness).
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process"),{classify,installable}=require("../cpuset-bank-audit");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-copied-imm-add-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java",
    oracle=process.argv[2]&&path.resolve(process.argv[2]),ROM=0x08000000;
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:90000,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const hex=n=>(n>>>0).toString(16).padStart(8,"0");
function fixture(id,copy,wrapper,start,dst){
    const rom=Buffer.alloc(0x40100,255),h=(p,x)=>rom.writeUInt16LE(x,p),w=(p,x)=>rom.writeUInt32LE(x>>>0,p);
    const site=id?26:20,target=id?10:36,source=3,imm=id?11:7,
        operand=id?30:6,disp=id?imm-operand:imm+operand,mark=0x66+id,ret=copy+14;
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
    h(start,0xe000|((site-8)>>1)); // reach the producer before the computed dispatch
    h(start+site-4,0x2000|source<<8|imm);
    h(start+site-2,(id?0x3800:0x3000)|source<<8|operand);
    h(start+site,0x449f);h(start+site+2,0x24ee);
    h(start+target,id?0xd401:0xd501); // BMI/BPL verifies the live arithmetic N flag.
    h(start+target+2,0x20ee);h(start+target+4,0x4770);
    h(start+target+6,0x2000|mark);h(start+target+8,0x4770);
    return {rom,site,source,disp,target,mark,start,dst};
}
const probe=`
package com.gba2apk.game;
final class CopiedImmediateAddProbe {
    public static void main(String[] a){
        int base=Integer.parseUnsignedInt(a[0],16),delta=Integer.parseUnsignedInt(a[1],16);
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not a detached Java build");
        g.stepFrame(700000);
        if(g.R[7]!=0x49)throw new AssertionError("caller did not resume");
        g.requireStartupCode(base+delta,2);
        boolean refused=false;
        try{g.requireStartupCode(base+delta-2,2);}catch(IllegalStateException ex){refused=ex.getMessage().contains("todavía no preparada");}
        if(!refused)throw new AssertionError("data entered installed code inventory");
        System.out.printf("%08x %08x %08x %08x%n",g.R[0],g.R[3],g.R[4],g.CPSR&0xf000003f);
        final int site=base+Integer.parseInt(a[2]),offset=Integer.parseInt(a[3]);
        g.R[3]=offset;g.R[15]=site;g.CPSR=0x8000003f;
        if(Program.run(g,site|1)<=0||g.R[15]!=base+delta||g.CPSR!=0x8000003f)
            throw new AssertionError("runtime transfer changed Thumb mode or flags");
        for(int bad:new int[]{offset+4,offset^1}){
            g.R[3]=bad;g.R[15]=site;
            refused=false;
            try{Program.run(g,site|1);}catch(IllegalStateException ex){
                refused=ex.getMessage().contains("destino de llamada RAM");
            }
            if(!refused||g.R[15]!=site||g.CPSR!=0x8000003f)
                throw new AssertionError("mutated displacement affected PC or CPSR");
        }
    }
}
`;
try{
    const check=path.join(tmp,"CopiedImmediateAddProbe.java");fs.writeFileSync(check,probe);
    for(const loc of [[0,0x220,0x340,0x400,0x03002100],[1,0x280,0x200,0x580,0x02002c00]]){
        const f=fixture(...loc),bank={source:ROM+f.start,dest:f.dst,bytes:64,entryPoints:[f.dst|1]},
            p=installable(f.rom);
        assert.equal(p.length,1,"only the proved bank is admitted");
        assert.equal(p[0].dest,f.dst);
        assert(p[0].instructions.some(x=>x.offset===f.target&&x.thumb));
        assert(!p[0].instructions.some(x=>x.offset===f.site+2));
        assert.deepEqual(p[0].guardedCalls,[{offset:f.site,reg:3,targets:[f.disp>>>0]}]);
        const mutate=(off,h)=>{const image=Buffer.from(f.rom);image.writeUInt16LE(h,f.start+off);return image;};
        for(const image of [mutate(f.site-4,0x4600),mutate(f.site-2,0x3006|(f.source^1)<<8),
                mutate(f.site-2,0x43c0|f.source<<3|3),mutate(f.site,0x44a7),
                mutate(f.site-4,0x2080|f.source<<8)]){
            assert(classify(image,bank,true).findings.length);
            assert.equal(installable(image).length,0);
        }
        // Initial root reaches ADD first. A distant, later processed root
        // jumps into the middle of the slice; neither root may validate it.
        for(const offset of [f.site-2,f.site]){
            const branchOff=48,branch=0xe000|(((offset-branchOff-4)>>1)&2047);
            // The additional root may precede or follow the ordinary root.
            for(const roots of [[f.dst|1,(f.dst+branchOff)|1],[(f.dst+branchOff)|1,f.dst|1]])
                assert(classify(mutate(branchOff,branch),{...bank,entryPoints:roots},true).findings.length);
        }
        const dataUser=2,pool=f.target&~3;
        const overlap=mutate(dataUser,0x4a00|((pool-((dataUser+4)&~3))>>2));
        overlap.writeUInt16LE(0x4770,f.start+dataUser+2);
        for(const roots of [[f.dst|1,(f.dst+dataUser)|1],[(f.dst+dataUser)|1,f.dst|1]])
            assert(classify(overlap,{...bank,entryPoints:roots},true).findings.some(s=>s.includes("solapa")||s.includes("incompatibles")));
        const d=fs.mkdtempSync(path.join(tmp,"case-")),cart=path.join(d,"fixture.gba"),
            gen=path.join(d,"gen"),classes=path.join(d,"classes");
        fs.writeFileSync(cart,f.rom);
        run(process.execPath,["tools/recompiler.js",cart,"180","--java-dir",gen,"--profile","tools/profile-empty.json",
            "--no-cartridge","--irq-bootstrap","--audit",path.join(d,"audit.json")]);
        const native=oracle?run(oracle,[cart,hex(f.dst+f.target)]):null;
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),check]);
        const result=run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.CopiedImmediateAddProbe",hex(f.dst),hex(f.target),String(f.site),String(f.disp)]);
        const expected=[f.mark,f.disp,f.dst+1,0x3f].map(hex).join(" ");
        assert.equal(result,expected,"detached "+hex(f.dst));
        if(oracle)assert.equal(native,expected,"native "+hex(f.dst));
    }
    console.log("PASS 2 copied Thumb ADDS/SUBS immediate + ADD-PC banks in Java; 22 structural and 4 live refusals"+(oracle?"; 2 native mGBA installs matched":""));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}

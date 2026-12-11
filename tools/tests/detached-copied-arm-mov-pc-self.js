"use strict";
// Cold CpuSet installation; ARM MOV PC,PC with a live predicate.
// Optional stock mGBA oracle: copied-thumb-shifted-add-pc-mgba.c
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process"),{classify,installable}=require("../cpuset-bank-audit");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-copied-arm-pc-self-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java",
    oracle=process.argv[2]&&path.resolve(process.argv[2]),ROM=0x08000000;
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:90000,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const hex=n=>(n>>>0).toString(16).padStart(8,"0");
function fixture(id,copy,wrapper,start,dst){
    const rom=Buffer.alloc(0x40100,255),h=(p,x)=>rom.writeUInt16LE(x,p),w=(p,x)=>rom.writeUInt32LE(x>>>0,p);
    const site=id?16:8,target=site+8,mark=0x66+id,ret=copy+14;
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
    h(start,0x4778);
    w(start+4,0xe3500001); // CMP r0,#1 (caller supplies r0=1)
    if(id){w(start+8,0xe1a00000);w(start+12,0xe1a00000);}
    w(start+site,0x01a0f00f); // MOVEQ PC,PC
    w(start+site+4,0xe3a05042); // Marker only on the false predicate.
    w(start+target,0xe3a00000|mark);w(start+target+4,0xe12fff1e);
    return {rom,site,target,mark,start,dst};
}
const probe=`
package com.gba2apk.game;
final class CopiedArmPcSelfProbe {
    public static void main(String[] a){
        int base=Integer.parseUnsignedInt(a[0],16),site=base+Integer.parseInt(a[1]);
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        g.stepFrame(700000);
        if(g.R[7]!=0x49||g.R[5]!=0)throw new AssertionError("wrong cold route or predicate marker");
        g.requireStartupCode(site+8,4);
        System.out.printf("%08x %08x %08x %08x%n",g.R[0],g.R[3],g.R[4],g.CPSR&0xf000003f);
        g.R[15]=site;g.CPSR=0x8000001f;
        if(Program.run(g,site)<=0||g.R[15]!=site+4||g.CPSR!=0x8000001f||
            Program.run(g,site+4)<=0||g.R[5]!=0x42||g.R[15]!=site+8)
            throw new AssertionError("untaken ARM predicate must retain flags and fall through");
    }
}
`;
try{
    const check=path.join(tmp,"CopiedArmPcSelfProbe.java");fs.writeFileSync(check,probe);
    for(const loc of [[0,0x220,0x340,0x400,0x03002100],[1,0x280,0x200,0x580,0x03002c00]]){
        const f=fixture(...loc),bank={source:ROM+f.start,dest:f.dst,bytes:64,entryPoints:[f.dst|1]},
            p=installable(f.rom);
        assert.equal(p.length,1,"only the proved bank is admitted");
        assert.equal(p[0].dest,f.dst);
        assert(p[0].instructions.some(x=>x.offset===f.target&&!x.thumb));
        assert.deepEqual(p[0].guardedCalls,[]);
        const mutate=(off,word)=>{const image=Buffer.from(f.rom);image.writeUInt32LE(word>>>0,f.start+off);return image;};
        for(const op of [0x01b0f00f,0x01a0f08f,0x01a0f003]){
            const image=mutate(f.site,op);
            assert(classify(image,bank,true).findings.length);
            assert.equal(installable(image).length,0);
        }
        const always=classify(mutate(f.site,0xe1a0f00f),bank,true);
        assert.deepEqual(always.findings,[]);
        assert(!always.instructions.some(x=>x.offset===f.site+4),"AL must skip the intervening word");
        const never=classify(mutate(f.site,0xf1a0f00f),bank,true);
        assert.deepEqual(never.findings,[]);
        assert(never.instructions.some(x=>x.offset===f.site+4)&&!never.entries.includes(f.dst+f.target),
            "NV must not claim a transfer");
        const short=classify(f.rom,{...bank,bytes:f.target},true);
        assert(short.findings.includes("destino fuera del banco"));
        // An independently reachable instruction uses the same word as a
        // literal. Neither traversal order may publish that code/data overlap.
        const dataUser=56,data=mutate(dataUser,0xe51f2000|(dataUser+8-f.target));
        data.writeUInt32LE(0xe12fff1e,f.start+dataUser+4);
        for(const roots of [[f.dst|1,f.dst+dataUser],[f.dst+dataUser,f.dst|1]])
            assert(classify(data,{...bank,entryPoints:roots},true).findings.some(z=>z.includes("solapa")||z.includes("incompatibles")));
        const d=fs.mkdtempSync(path.join(tmp,"case-")),cart=path.join(d,"fixture.gba"),
            gen=path.join(d,"gen"),classes=path.join(d,"classes");
        fs.writeFileSync(cart,f.rom);
        run(process.execPath,["tools/recompiler.js",cart,"180","--java-dir",gen,"--profile","tools/profile-empty.json",
            "--no-cartridge","--irq-bootstrap","--audit",path.join(d,"audit.json")]);
        const audited=JSON.parse(fs.readFileSync(path.join(d,"audit.json"),"utf8")).coverage.codeDomains.installedBanks;
        assert.equal(audited.banks,1);
        assert.equal(audited.missingStaticCandidates,0);
        assert(audited.byTransfer["static-candidate"]>=2);
        const native=oracle?run(oracle,[cart,hex(f.dst+f.target)]):null;
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),check]);
        const result=run(java,["-Xmx96m","-XX:-UsePerfData","-cp",classes,"com.gba2apk.game.CopiedArmPcSelfProbe",hex(f.dst),String(f.site)]);
        const expected=[f.mark,ROM+loc[1]+15,f.dst+1,0x2000003f].map(hex).join(" ");
        assert.equal(result,expected,"detached "+hex(f.dst));
        if(oracle)assert.equal(native,expected,"native "+hex(f.dst));
    }
    console.log("PASS 2 cold installed ARM PC-self transfers and bypasses in Java; 12 structural refusals"+(oracle?"; 2 native mGBA installs matched":""));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}

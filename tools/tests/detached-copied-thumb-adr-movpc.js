"use strict";
// Cold CpuSet installation; a relocated ADR feeds MOV PC without exchanging instruction sets.
// Optional stock mGBA oracle: copied-thumb-shifted-add-pc-mgba.c
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process"),{classify,installable}=require("../cpuset-bank-audit");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-copied-adr-movpc-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java",
    oracle=process.argv[2]&&path.resolve(process.argv[2]),ROM=0x08000000;
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:90000,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const hex=n=>(n>>>0).toString(16).padStart(8,"0");
function fixture(id,copy,wrapper,start,dst,high){
    const rom=Buffer.alloc(0x40100,255),h=(p,x)=>rom.writeUInt16LE(x,p),w=(p,x)=>rom.writeUInt32LE(x>>>0,p);
    const tag=high?(id?3:1):id?2:0,adr=id?2:0,site=adr+2+(tag?2:0)+(high?2:0),reg=high?(id?12:8):3,
        target=(id?32:24)+(tag&2),mark=0x66+id+(high?8:0),ret=copy+14,actual=dst+target+(tag&1);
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
    if(id)h(start,0x46c0);
    h(start+adr,0xa300|(((target&~3)-((adr+4)&~3))>>2)); // ADR R3
    if(tag)h(start+adr+2,0x3300|tag);
    if(high)h(start+site-2,0x4698|(reg&7)); // MOV R8/R12,R3
    h(start+site,0x4687|reg<<3); // MOV PC,Rm remains Thumb even for an untagged destination
    h(start+site+2,0x24ee);
    h(start+target,0x2000|mark);h(start+target+2,0x4770);
    return {rom,site,reg,target,mark,start,dst,adr,actual,high,tag};

}
const probe=`
package com.gba2apk.game;
final class CopiedAdrMovPcProbe {
    public static void main(String[] a){
        int base=Integer.parseUnsignedInt(a[0],16),delta=Integer.parseUnsignedInt(a[1],16),
            site=Integer.parseInt(a[2]),reg=Integer.parseInt(a[3]);
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not a detached Java build");
        g.stepFrame(700000);
        if(g.R[7]!=0x49||g.R[reg]!=g.R[3])throw new AssertionError("wrong copied return or high register");
        g.requireStartupCode(base+delta,2);
        System.out.printf("%08x %08x %08x %08x%n",g.R[0],g.R[3],g.R[4],g.CPSR&0xf000003f);
        int actual=g.R[3];
        g.R[reg]=actual^1;g.CPSR=0x4000003f;g.R[15]=base+site;
        if(Program.run(g,(base+site)|1)<=0||g.R[15]!=base+delta||g.CPSR!=0x4000003f)
            throw new AssertionError("same halfword must keep Thumb state and flags");
        for(int bad:new int[]{(actual+2)&~1,actual+4}){
            g.R[reg]=bad;g.CPSR=0x4000003f;g.R[15]=base+site;
            boolean refused=false;
            try{Program.run(g,(base+site)|1);}catch(IllegalStateException ex){refused=ex.getMessage().contains("destino de llamada RAM no comprobado");}
            if(!refused||g.R[15]!=base+site||g.CPSR!=0x4000003f)
                throw new AssertionError("modified alias changed PC or ISA before validation");
        }
    }
}
`;
try{
    const check=path.join(tmp,"CopiedAdrMovPcProbe.java");fs.writeFileSync(check,probe);
    for(const loc of [[0,0x220,0x340,0x400,0x03002100],[1,0x280,0x200,0x580,0x02002c00]])
      for(const high of [false,true]){
        const f=fixture(...loc,high),bank={source:ROM+f.start,dest:f.dst,bytes:64,entryPoints:[f.dst|1]},
            p=installable(f.rom);
        assert.equal(p.length,1,"only the proved bank is admitted");
        assert.equal(p[0].dest,f.dst);
        assert(p[0].instructions.some(x=>x.offset===f.target&&x.thumb));
        assert(!p[0].instructions.some(x=>x.offset===f.site+2));
        assert.deepEqual(p[0].guardedCalls,[{offset:f.site,reg:f.reg,targets:[f.actual&~1,f.actual|1]}]);
        const mutate=(off,h)=>{const image=Buffer.from(f.rom);image.writeUInt16LE(h,f.start+off);return image;};
        for(const image of [mutate(f.adr,0x4600),mutate(f.adr,0xa3ff),...(f.high?[mutate(f.site-2,0x46a0|(f.reg&7))]:[]),
                            mutate(f.site,0x46a7),...(f.tag?[mutate(f.adr+2,0x3304)]:[])]){
            assert(classify(image,bank,true).findings.length);
            assert.equal(installable(image).length,0);
        }
        for(const offset of [...new Set([...(f.tag?[f.adr+2]:[]),...(f.high?[f.site-2]:[]),f.site])]){
            const branchOff=56,branch=0xe000|(((offset-branchOff-4)>>1)&2047);
            for(const roots of [[f.dst|1,(f.dst+branchOff)|1],[(f.dst+branchOff)|1,f.dst|1]])
                assert(classify(mutate(branchOff,branch),{...bank,entryPoints:roots},true).findings.length);
        }
        const dataUser=16,data=mutate(dataUser,0x4a00|(((f.target&~3)-(dataUser+4))>>2));
        data.writeUInt16LE(0x4770,f.start+dataUser+2);
        for(const roots of [[f.dst|1,(f.dst+dataUser)|1],[(f.dst+dataUser)|1,f.dst|1]])
            assert(classify(data,{...bank,entryPoints:roots},true).findings.some(x=>x.includes("solapa")||x.includes("incompatibles")));
        const d=fs.mkdtempSync(path.join(tmp,"case-")),cart=path.join(d,"fixture.gba"),
            gen=path.join(d,"gen"),classes=path.join(d,"classes");
        fs.writeFileSync(cart,f.rom);
        run(process.execPath,["tools/recompiler.js",cart,"180","--java-dir",gen,"--profile","tools/profile-empty.json",
            "--no-cartridge","--irq-bootstrap","--audit",path.join(d,"audit.json")]);
        const code=JSON.parse(fs.readFileSync(path.join(d,"audit.json"),"utf8")).coverage.codeDomains.installedBanks;
        assert.equal(code.banks,1);assert.equal(code.missingStaticCandidates,0);
        assert(code.byTransfer["guarded-indirect"]>=1);
        const native=oracle?run(oracle,[cart,hex(f.dst+f.target)]):null;
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),check]);
        const result=run(java,["-Xmx96m","-XX:-UsePerfData","-cp",classes,"com.gba2apk.game.CopiedAdrMovPcProbe",hex(f.dst),hex(f.target),String(f.site),String(f.reg)]);
        const expected=[f.mark,f.actual,f.dst+1,0x3f].map(hex).join(" ");
        assert.equal(result,expected,"detached "+hex(f.dst));
        if(oracle)assert.equal(native,expected,"native "+hex(f.dst));
    }
    console.log("PASS 4 cold relocated Thumb ADR/MOV PC banks in Java; 43 structural and 8 live mutation refusals"+(oracle?"; 4 native mGBA installs matched":""));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}

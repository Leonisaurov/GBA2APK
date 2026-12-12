"use strict";
// Cold CpuSet installation; a local word feeds a veneer through either a high or a low register.
// Optional stock mGBA oracle: copied-thumb-shifted-add-pc-mgba.c
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process"),{classify,installable}=require("../cpuset-bank-audit");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-copied-high-lit-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java",
    oracle=process.argv[2]&&path.resolve(process.argv[2]),ROM=0x08000000;
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:90000,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const hex=n=>(n>>>0).toString(16).padStart(8,"0");
function fixture(id,copy,wrapper,start,dst,kind,low){
    const rom=Buffer.alloc(0x40100,255),h=(p,x)=>rom.writeUInt16LE(x,p),w=(p,x)=>rom.writeUInt32LE(x>>>0,p);
    const site=4+id*2,reg=(low?5:8)+id,target=kind==="arm"?24:18+id*2,
        mark=0x66+id,ret=copy+14,poolOff=48,actual=dst+target+(kind==="thumb"?1:0);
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
    h(start+site-4,0x4b00|((poolOff-(site&~3))>>2));
    h(start+site-2,low?0x0018|reg:0x4698|(reg&7)); // LSLS #0 (MOVS) or high MOV
    h(start+site,(kind==="mov"?0x4687:0x4700)|reg<<3);
    h(start+site+2,0x24ee);
    if(kind==="arm"){
        w(start+target,0xe3a00000|mark);w(start+target+4,0xe12fff1e);
    }else{h(start+target,0x2000|mark);h(start+target+2,0x4770);}
    w(start+poolOff,actual);
    return {rom,site,reg,target,mark,start,dst,poolOff,actual,kind};
}
const probe=`
package com.gba2apk.game;
final class CopiedHighLiteralProbe {
    public static void main(String[] a){
        int base=Integer.parseUnsignedInt(a[0],16),delta=Integer.parseUnsignedInt(a[1],16),
            site=Integer.parseInt(a[2]),reg=Integer.parseInt(a[3]),pool=Integer.parseInt(a[4]);
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not a detached Java build");
        g.stepFrame(700000);
        if(g.R[7]!=0x49||g.R[reg]!=g.R[3])throw new AssertionError("wrong copied return or high register");
        g.requireStartupCode(base+delta,2);
        System.out.printf("%08x %08x %08x %08x%n",g.R[0],g.R[3],g.R[4],g.CPSR&0xf000003f);
        int actual=g.R[3],bad=actual+4;
        g.ww(base+pool,bad);g.CPSR=0x3f;g.R[15]=base+site-4;
        if(reg<8)g.CPSR=0xf000003f;
        if(Program.run(g,(base+site-4)|1)<=0||g.R[3]!=bad||
            Program.run(g,(base+site-2)|1)<=0||g.R[reg]!=bad)
            throw new AssertionError("literal/alias must still load the live pointer");
        if(reg<8&&g.CPSR!=0x3000003f)throw new AssertionError("MOVS must update NZ and preserve CV/T");
        boolean refused=false;
        try{Program.run(g,(base+site)|1);}catch(IllegalStateException ex){refused=ex.getMessage().contains("destino de llamada RAM no comprobado");}
        if(!refused||g.R[15]!=base+site||(g.CPSR&32)==0)
            throw new AssertionError("modified pointer reached PC/ISA before validation");
    }
}
`;
try{
    const check=path.join(tmp,"CopiedHighLiteralProbe.java");fs.writeFileSync(check,probe);
    const baseline=!!process.env.LOW_LITERAL_BASELINE;
    for(const low of baseline?[true]:[false,true])for(const loc of [[0,0x220,0x340,0x400,0x03002100],[1,0x280,0x200,0x580,0x03002c00]])
      for(const kind of ["arm","thumb","mov"]){
        const f=fixture(...loc,kind,low),bank={source:ROM+f.start,dest:f.dst,bytes:64,entryPoints:[f.dst|1]},
            p=installable(f.rom);
        const expected=[f.mark,f.actual,f.dst+1,0x3f].map(hex).join(" ");
        if(baseline){
            assert(oracle,"baseline needs stock mGBA");
            assert.equal(p.length,0);
            const d=fs.mkdtempSync(path.join(tmp,"baseline-")),cart=path.join(d,"test.gba"),audit=path.join(d,"audit.json");
            fs.writeFileSync(cart,f.rom);
            assert.equal(run(oracle,[cart,hex(f.dst+f.target)]),expected);
            run(process.execPath,["tools/recompiler.js",cart,"180","--java-dir",path.join(d,"java"),"--profile",
                "tools/profile-empty.json","--no-cartridge","--irq-bootstrap","--audit",audit]);
            assert.equal(JSON.parse(fs.readFileSync(audit,"utf8")).coverage.codeDomains.installedBanks.banks,0);
            continue;
        }
        assert.equal(p.length,1,"only the proved bank is admitted");
        assert.equal(p[0].dest,f.dst);
        assert(p[0].instructions.some(x=>x.offset===f.target&&x.thumb===(kind!=="arm")));
        assert(!p[0].instructions.some(x=>x.offset===f.site+2));
        assert.deepEqual(p[0].guardedCalls,[{offset:f.site,reg:f.reg,
            ...(kind==="mov"?{targets:[f.actual,f.actual|1]}:{target:f.actual})}]);
        const mutate=(off,h)=>{const image=Buffer.from(f.rom);image.writeUInt16LE(h,f.start+off);return image;};
        for(const image of [mutate(f.site-4,0x4600),mutate(f.site-2,low?0x0058|f.reg:0x46a0|(f.reg&7)),
                            mutate(f.site,0x4720)]){
            assert(classify(image,bank,true).findings.length);
            assert.equal(installable(image).length,0);
        }
        for(const offset of [f.site-2,f.site]){
            const branchOff=56,branch=0xe000|(((offset-branchOff-4)>>1)&2047);
            for(const roots of [[f.dst|1,(f.dst+branchOff)|1],[(f.dst+branchOff)|1,f.dst|1]])
                assert(classify(mutate(branchOff,branch),{...bank,entryPoints:roots},true).findings.length);
        }
        const overlap=Buffer.from(f.rom);overlap.writeUInt32LE(f.dst+f.poolOff,f.start+f.poolOff);
        assert(classify(overlap,bank,true).findings.length);
        const d=fs.mkdtempSync(path.join(tmp,"case-")),cart=path.join(d,"fixture.gba"),
            gen=path.join(d,"gen"),classes=path.join(d,"classes");
        fs.writeFileSync(cart,f.rom);
        run(process.execPath,["tools/recompiler.js",cart,"180","--java-dir",gen,"--profile","tools/profile-empty.json",
            "--no-cartridge","--irq-bootstrap","--audit",path.join(d,"audit.json")]);
        const native=oracle?run(oracle,[cart,hex(f.dst+f.target)]):null;
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),check]);
        const result=run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.CopiedHighLiteralProbe",hex(f.dst),hex(f.target),String(f.site),String(f.reg),String(f.poolOff)]);
        assert.equal(result,expected,"detached "+hex(f.dst));
        if(oracle)assert.equal(native,expected,"native "+hex(f.dst));
    }
    console.log(baseline?"Baseline rejects 6 low-register literal veneers executed by mGBA":
        "PASS 12 cold literal veneers, 96 structural and 12 live refusals (high MOV and low MOVS)"+
        (oracle?"; 12 native mGBA installs matched":""));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}

"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process"),{classify,installable}=require("../cpuset-bank-audit");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-arm-adr-mov-pc-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),ROM=0x08000000;
assert(oracle,"pass stock oracle compiled from copied-thumb-bx-rom-mgba.c");
const baseline=process.env.COPIED_ARM_ADR_MOV_PC_BASELINE==="1";
const run=(bin,args)=>execFileSync(bin,args,{encoding:"utf8",cwd:root,timeout:90000}).trim();
const src=d=>fs.readdirSync(d).filter(x=>x.endsWith(".java")).map(x=>path.join(d,x));
const hex=x=>(x>>>0).toString(16).padStart(8,"0");
function fixture(id,copy,wrapper,start,dst,taken){
    const rom=Buffer.alloc(0x40100,255),h=(p,x)=>rom.writeUInt16LE(x,p),w=(p,x)=>rom.writeUInt32LE(x>>>0,p);
    const ret=copy+14,site=24,target=id?8:36,raw=dst+target,mark=0x69+id;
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

    h(start,0x4778);                        // Thumb BX PC enters ARM at +4.
    w(start+4,branch(start+4,start+16));    // Jump over backward landing.
    w(start+16,taken?0xe3500001:0xe3500000);
    const delta=target-(site-4+8);
    w(start+site-4,(delta<0?0xe24f3000:0xe28f3000)|Math.abs(delta)); // ADR r3
    w(start+site,0x01a0f003);               // MOVEQ PC,r3, S clear
    w(start+site+4,0xe3a00044);w(start+site+8,0xe12fff1e);
    w(start+target,0xe3a00000|mark);w(start+target+4,0xe12fff1e);
    return {rom,site,raw,mark,start,dst};
}

const probe=`
package com.gba2apk.game;
final class CopiedArmAdrMovPc {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int base=Integer.parseUnsignedInt(args[0],16),site=Integer.parseInt(args[1]);
        Game g=new Game(new byte[0]);g.stepFrame(700000);
        if(g.R[7]!=0x49)throw new AssertionError("cold route did not return");
        System.out.printf("%08x %08x %08x%n",g.R[0],g.R[3],g.CPSR&0xf000003f);
        int target=Integer.parseUnsignedInt(args[2],16);
        java.util.List<Integer> reads=new java.util.ArrayList<Integer>();
        g.wordObserver=(read,addr,value)->{if(read)reads.add(addr);};
        g.CPSR=0x6000001f;g.R[15]=base+site;
        if(Program.run(g,base+site)<=0||g.R[15]!=target||g.CPSR!=0x6000001f||!reads.isEmpty())
            throw new AssertionError("valid taken predicate must branch without bus read");
        for(int other:new int[]{target^1,target+4,base,0x12c07069}){
            g.R[3]=other;g.CPSR=0x6000001f;g.R[15]=base+site;
            boolean reject=false;
            try{Program.run(g,base+site);}
            catch(IllegalStateException e){reject=e.getMessage().contains("destino de llamada RAM");}
            if(!reject||g.R[15]!=base+site||g.CPSR!=0x6000001f||!reads.isEmpty())
                throw new AssertionError("changed target reached taken branch");
            g.CPSR=0x2000001f;g.R[15]=base+site;
            if(Program.run(g,base+site)<=0||g.R[15]!=base+site+4||g.CPSR!=0x2000001f||!reads.isEmpty())
                throw new AssertionError("false predicate did not fall through");
        }
    }
}
`;
try{
    const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java",check=path.join(tmp,"CopiedArmAdrMovPc.java");
    fs.writeFileSync(check,probe);
    for(const spec of [[0,0x220,0x340,0x400,0x03002100],[1,0x280,0x200,0x580,0x02003300]])for(const taken of [false,true]){
        const [id]=spec,f=fixture(...spec,taken),bank={source:ROM+f.start,dest:f.dst,bytes:64,entryPoints:[f.dst|1]},
            d=fs.mkdtempSync(path.join(tmp,"case-")),cart=path.join(d,"fixture.gba"),gen=path.join(d,"gen"),
            audit=path.join(d,"audit.json"),classes=path.join(d,"classes"),expect=[taken?f.mark:0x44,f.raw,0x2000003f].map(hex).join(" ");
        fs.writeFileSync(cart,f.rom);
        assert.equal(run(oracle,[cart]),expect);
        run(process.execPath,["tools/recompiler.js",cart,"180","--java-dir",gen,"--profile","tools/profile-empty.json",
            "--no-cartridge","--irq-bootstrap","--audit",audit]);
        const accepted=JSON.parse(fs.readFileSync(audit,"utf8")).coverage.codeDomains.installedBanks;
        assert.equal(accepted.banks,baseline?0:1);
        if(baseline)continue;
        assert(accepted.byTransfer["guarded-indirect"]>=1);
        const plan=installable(f.rom)[0];
        assert.deepEqual(plan.externalTargets,[]);
        assert.deepEqual(plan.guardedCalls,[{offset:f.site,reg:3,target:f.raw,condition:0}]);
        const mutate=(off,v)=>{const b=Buffer.from(f.rom);b.writeUInt32LE(v>>>0,f.start+off);return b;};
        const prior=f.rom.readUInt32LE(f.start+f.site-4);
        for(const bad of [mutate(f.site-4,prior&0x0fffffff),mutate(f.site-4,prior|0x00100000),
            mutate(f.site-4,prior^1),mutate(f.site-4,(prior&0xfffff000)|0xff),
            mutate(f.site-4,0xe24f3004),mutate(f.site,0x01a0f004)]){
            assert(classify(bad,bank).findings.length);
            assert.equal(installable(bad).length,0);
        }
        const intruder=56,branch=0xea000000|((f.site-intruder-8)>>2&0xffffff);
        for(const roots of [[f.dst|1,f.dst+intruder],[f.dst+intruder,f.dst|1]])
            assert(classify(mutate(intruder,branch),{...bank,entryPoints:roots}).findings.length);
        fs.unlinkSync(cart);
        run(java,["-Xmx260m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),check]);
        const actual=run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.CopiedArmAdrMovPc",hex(f.dst),String(f.site),hex(f.raw)]);
        assert.equal(actual,expect);
    }
    console.log(baseline?"BASELINE four copied ARM ADR/MOV PC cases rejected in Java audit":
        "PASS four cold copied ARM ADR/MOV PC cases, 32 structural and 32 live checks");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}

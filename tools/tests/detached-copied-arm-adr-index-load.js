"use strict";
// Cold CpuSet installation; an ADR base plus a scaled index addresses a mutable local word.
// Optional stock mGBA oracle: copied-thumb-shifted-add-pc-mgba.c
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process"),{classify,installable}=require("../cpuset-bank-audit");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-copied-arm-adr-index-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java",
    oracle=process.argv[2]&&path.resolve(process.argv[2]),ROM=0x08000000;
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:90000,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const hex=n=>(n>>>0).toString(16).padStart(8,"0");
function fixture(id,copy,wrapper,start,dst,taken){
    const rom=Buffer.alloc(0x40100,255),h=(p,x)=>rom.writeUInt16LE(x,p),w=(p,x)=>rom.writeUInt32LE(x>>>0,p);
    const site=id?36:16,target=id?52:32,poolOff=id?16:48,index=id?3:5,
        baseOff=poolOff+(id?4*index:-4*index),adrOff=site-(id?4:8),indexOff=site-(id?8:4),
        mark=taken?0x66+id:0x42,ret=copy+14,actual=dst+target;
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
    h(copy+10,0x2000|Number(taken));h(copy+12,0x4720);h(ret,0x2749);h(ret+2,0xe7fe);
    h(wrapper,0xdf0b);h(wrapper+2,0x4770);
    rom.fill(0xff,start,start+64);
    h(start,0x4778);
    if(id)w(start+4,branch(4,24));
    w(start+(id?24:4),0xe3500001);
    const displacement=baseOff-adrOff-8;
    w(start+adrOff,(displacement<0?0xe24f6000:0xe28f6000)|Math.abs(displacement));
    w(start+indexOff,0xe3a03000|index);
    w(start+site,id?0x0716f103:0x0796f103); // LDREQ PC,[R6,±R3,LSL #2].
    w(start+site+4,0xe3a00042);w(start+site+8,0xe12fff1e);
    w(start+target,0xe3a00000|mark);w(start+target+4,0xe12fff1e);
    w(start+poolOff,actual);
    return {rom,site,target,mark,start,dst,poolOff,actual,index,baseOff,adrOff,indexOff,taken};
}
const probe=`
package com.gba2apk.game;
final class CopiedArmAdrIndexLoadProbe {
    public static void main(String[] a){
        int base=Integer.parseUnsignedInt(a[0],16),target=Integer.parseUnsignedInt(a[1],16),
            site=base+Integer.parseInt(a[2]),index=Integer.parseInt(a[3]),pool=base+Integer.parseInt(a[4]),
            baseAddr=base+Integer.parseInt(a[5]),scale=Integer.parseInt(a[6]);
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not a detached Java build");
        g.stepFrame(700000);
        if(g.R[7]!=0x49||g.R[3]!=index||g.R[6]!=baseAddr)throw new AssertionError("wrong installed return or index register");
        g.requireStartupCode(base+target,4);
        System.out.printf("%08x %08x %08x %08x%n",g.R[0],g.R[3],g.R[4],g.CPSR&0xf000003f);
        java.util.List<Integer> reads=new java.util.ArrayList<Integer>();
        g.wordObserver=(read,addr,value)->{if(read)reads.add(addr);};
        g.R[15]=site;g.CPSR=0x4000001f;
        if(Program.run(g,site)<=0||g.R[15]!=base+target||reads.size()!=1||reads.get(0)!=pool)
            throw new AssertionError("taken path did not read exactly one live word");
        g.R[15]=site;g.CPSR=0x1f;g.R[3]=g.R[6]=0x04000000;reads.clear();
        if(Program.run(g,site)<=0||g.R[15]!=site+4||g.CPSR!=0x1f||!reads.isEmpty())
            throw new AssertionError("untaken path must not touch a base, guard or bus");
        for(int bad=0;bad<4;bad++){
            g.R[15]=site;g.CPSR=0x4000001f;reads.clear();
            g.R[6]=bad==0?0x04000000:bad==3?baseAddr-scale:baseAddr;
            g.R[3]=bad==1||bad==3?index+1:index;
            if(bad==2)g.ww(pool,(base+target)|1);
            boolean refused=false;
            try{Program.run(g,site);}catch(IllegalStateException ex){
                refused=ex.getMessage().contains(bad==0||bad==3?"base de salto RAM":bad==1?"índice de salto RAM":"destino de llamada RAM");
            }
            if(!refused||g.R[15]!=site||g.CPSR!=0x4000001f||reads.size()!=(bad==2?1:0))
                throw new AssertionError("mutation reached bus/PC/ISA beyond proved boundary");
        }
    }
}
`;
try{
    const check=path.join(tmp,"CopiedArmAdrIndexLoadProbe.java");fs.writeFileSync(check,probe);
    for(const loc of [[0,0x220,0x340,0x400,0x03002100],[1,0x280,0x200,0x580,0x02002c00]])for(const taken of [true,false]){
        const f=fixture(...loc,taken),bank={source:ROM+f.start,dest:f.dst,bytes:64,entryPoints:[f.dst|1]},
            p=installable(f.rom);
        if(process.env.BANK_BASELINE){
            assert.equal(p.length,0,"baseline must reject this family");
            assert(oracle,"baseline comparison requires native oracle");
            const cart=path.join(tmp,"baseline.gba");fs.writeFileSync(cart,f.rom);
            assert.equal(run(oracle,[cart,hex(f.dst+(taken?f.target:f.site+4))]),
                [f.mark,f.index,f.dst+1,taken?0x2000003f:0x0000003f].map(hex).join(" "));
            continue;
        }
        assert.equal(p.length,1,"only the proved bank is admitted");
        assert.equal(p[0].dest,f.dst);
        assert(p[0].instructions.some(x=>x.offset===f.target&&!x.thumb));
        assert.deepEqual(p[0].guardedCalls,[{offset:f.site,reg:6,baseAddress:f.dst+f.baseOff,indexReg:3,indexValue:f.index,
            literalOffset:f.poolOff,target:f.actual,condition:0}]);
        const mutate=(off,word)=>{const image=Buffer.from(f.rom);image.writeUInt32LE(word>>>0,f.start+off);return image;};
        const instruction=f.rom.readUInt32LE(f.start+f.site),adr=f.rom.readUInt32LE(f.start+f.adrOff);
        for(const image of [mutate(f.indexOff,0x03a03000|f.index),mutate(f.indexOff,0xe3a030ff),
                            mutate(f.adrOff,(adr&0x0fffffff)>>>0),mutate(f.adrOff,adr^0x1000),
                            mutate(f.site,instruction|0x20),mutate(f.site,instruction|0x200000),
                            mutate(f.site,instruction|0x10),mutate(f.site,instruction^0x50000),
                            mutate(f.poolOff,f.dst+f.poolOff),mutate(f.poolOff,f.dst+f.target+1)]){
            assert(classify(image,bank,true).findings.length);
            assert.equal(installable(image).length,0);
        }
        const branchOff=60;
        for(const into of [f.site-4,f.site]){
            const intruder=mutate(branchOff,0xea000000|(((into-branchOff-8)>>2)&0xffffff));
            for(const roots of [[f.dst|1,f.dst+branchOff],[f.dst+branchOff,f.dst|1]])
                assert(classify(intruder,{...bank,entryPoints:roots},true).findings.length);
        }
        const dataUser=f.site===16?56:8,disp=f.target-dataUser-8,
            data=mutate(dataUser,(disp<0?0xe51f2000:0xe59f2000)|Math.abs(disp));
        data.writeUInt32LE(0xe12fff1e,f.start+dataUser+4);
        for(const roots of [[f.dst|1,f.dst+dataUser],[f.dst+dataUser,f.dst|1]])
            assert(classify(data,{...bank,entryPoints:roots},true).findings.some(s=>s.includes("solapa")||s.includes("incompatibles")));
        const d=fs.mkdtempSync(path.join(tmp,"case-")),cart=path.join(d,"fixture.gba"),
            gen=path.join(d,"gen"),classes=path.join(d,"classes");
        fs.writeFileSync(cart,f.rom);
        run(process.execPath,["tools/recompiler.js",cart,"180","--java-dir",gen,"--profile","tools/profile-empty.json",
            "--no-cartridge","--irq-bootstrap","--audit",path.join(d,"audit.json")]);
        const audit=JSON.parse(fs.readFileSync(path.join(d,"audit.json"),"utf8")).coverage.codeDomains.installedBanks;
        assert.equal(audit.banks,1);assert.equal(audit.missingStaticCandidates,0);
        assert(audit.byTransfer["guarded-indirect"]>=1);
        const native=oracle?run(oracle,[cart,hex(f.dst+(taken?f.target:f.site+4))]):null;
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),check]);
        const result=run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.CopiedArmAdrIndexLoadProbe",hex(f.dst),hex(f.target),String(f.site),String(f.index),String(f.poolOff),String(f.baseOff),String(loc[0]?-4:4)]);
        const expected=[f.mark,f.index,f.dst+1,taken?0x2000003f:0x0000003f].map(hex).join(" ");
        assert.equal(result,expected,"detached "+hex(f.dst));
        if(oracle)assert.equal(native,expected,"native "+hex(f.dst));
    }
    console.log(process.env.BANK_BASELINE?"BASELINE rejects 4 banks which native mGBA executes":
        "PASS 4 cold ADR-indexed ARM PC loads in Java; 64 structural and 16 live mutation refusals"+(oracle?"; 4 native mGBA installs matched":""));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}

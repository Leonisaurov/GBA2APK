"use strict";
// Cold CpuSet installation: LDM{IA,IB,DA,DB}EQ Rn,{R2,R5,PC} from an owned table.
// Optional stock mGBA oracle: copied-thumb-shifted-add-pc-mgba.c
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process"),{classify,installable}=require("../cpuset-bank-audit");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-copied-arm-ldm-registers-pc-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java",
    oracle=process.argv[2]&&path.resolve(process.argv[2]),ROM=0x08000000;
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:90000,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const hex=n=>(n>>>0).toString(16).padStart(8,"0");
function fixture(id,copy,wrapper,start,dst,mode){
    const rom=Buffer.alloc(0x40100,255),h=(p,x)=>rom.writeUInt16LE(x,p),w=(p,x)=>rom.writeUInt32LE(x>>>0,p);
    const site=12,target=28+4*id,poolOff=48,baseOff=poolOff-((mode&2)?((mode&1)?12:8):((mode&1)?-4:0)),
        lane2=0x60+2*id,lane5=0x27+id,mark=lane2-lane5,ret=copy+14,actual=dst+target;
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
    w(start+4,0xe3500001); // CMP r0,#1, selected by the cold caller.
    w(start+8,0xe28f3000|(baseOff-16));
    w(start+site,0x08138024|((mode&1)?0x01000000:0)|((mode&2)?0x00800000:0));
    w(start+site+4,0xe3a00042);w(start+site+8,0xe12fff1e);
    w(start+target,0xe0420005); // SUB r0,r2,r5 tests both ordered lanes.
   w(start+target+4,0xe12fff1e);
    w(start+poolOff-8,lane2);w(start+poolOff-4,lane5);w(start+poolOff,actual);
    return {rom,site,target,mark,start,dst,poolOff,actual,baseOff};
}
const probe=`
package com.gba2apk.game;
final class CopiedArmLdmRegistersPcProbe {
    public static void main(String[] a){
        int base=Integer.parseUnsignedInt(a[0],16),target=Integer.parseUnsignedInt(a[1],16),
            site=base+Integer.parseInt(a[2]),baseAddr=base+Integer.parseInt(a[3]),pool=base+Integer.parseInt(a[4]);
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not a detached Java build");
        g.stepFrame(700000);
        if(g.R[7]!=0x49||g.R[3]!=baseAddr)throw new AssertionError("wrong installed return or ADR register");
        g.requireStartupCode(base+target,4);
        int lane2=g.R[2],lane5=g.R[5];
        if(lane2-lane5!=g.R[0])throw new AssertionError("ordered cold payload lanes missing");
        System.out.printf("%08x %08x %08x %08x%n",g.R[0],g.R[3],g.R[4],g.CPSR&0xf000003f);
        java.util.List<Integer> reads=new java.util.ArrayList<Integer>();
        g.wordObserver=(read,addr,value)->{if(read)reads.add(addr);};
        g.ww(pool-8,0x11223344);g.ww(pool-4,0x55667788);
        g.R[15]=site;g.CPSR=0x4000001f;
        if(Program.run(g,site)<=0||g.R[15]!=base+target||g.R[2]!=0x11223344||g.R[5]!=0x55667788||
            g.R[3]!=baseAddr||g.CPSR!=0x4000001f||
            !reads.equals(java.util.Arrays.asList(pool-8,pool-4,pool)))
            throw new AssertionError("taken path must read each live lane once in order");
        g.R[15]=site;g.CPSR=0x1f;g.R[3]=0x04000000;reads.clear();
        if(Program.run(g,site)<=0||g.R[15]!=site+4||!reads.isEmpty())
            throw new AssertionError("untaken path must not touch a base, guard or bus");
        // A rejected PC must not publish newly read payload values.
        g.ww(pool-8,0x77665544);g.ww(pool-4,0x99887766);
        for(int bad=0;bad<2;bad++){
            g.R[15]=site;g.CPSR=0x4000001f;reads.clear();
            g.R[3]=bad==0?0x04000000:baseAddr;
            if(bad==1)g.ww(pool,(base+target)|1);
            boolean refused=false;
            try{Program.run(g,site);}catch(IllegalStateException ex){
                refused=ex.getMessage().contains(bad==0?"base de salto RAM":"destino de llamada RAM");
            }
            if(!refused||g.R[15]!=site||g.CPSR!=0x4000001f||
                g.R[2]!=0x11223344||g.R[5]!=0x55667788||
                (bad==0?!reads.isEmpty():!reads.equals(java.util.Arrays.asList(pool-8,pool-4,pool))))
                throw new AssertionError("mutation reached bus/PC/ISA beyond proved boundary");
        }
    }
}
`;
try{
    const check=path.join(tmp,"CopiedArmLdmRegistersPcProbe.java");fs.writeFileSync(check,probe);
    for(let mode=0;mode<4;mode++)for(const loc of [[0,0x220,0x340,0x400,0x03002100],[1,0x280,0x200,0x580,0x02002c00]]){
        const f=fixture(...loc,mode),bank={source:ROM+f.start,dest:f.dst,bytes:64,entryPoints:[f.dst|1]},
            p=installable(f.rom);
        if(process.env.BANK_BASELINE){
            assert.equal(p.length,0,"baseline must reject this family");
            assert(oracle,"baseline comparison requires a native oracle");
            const audit=path.join(tmp,"baseline-audit-"+mode+"-"+loc[0]+".json");
            const cart=path.join(tmp,"baseline.gba");fs.writeFileSync(cart,f.rom);
            run(process.execPath,["tools/recompiler.js",cart,"180","--java-dir",path.join(tmp,"baseline-java-"+mode+"-"+loc[0]),
                "--profile","tools/profile-empty.json","--no-cartridge","--irq-bootstrap","--audit",audit]);
            assert.equal(JSON.parse(fs.readFileSync(audit,"utf8")).coverage.codeDomains.installedBanks.banks,0);
            assert.equal(run(oracle,[cart,hex(f.dst+f.target)]),
                [f.mark,f.dst+f.baseOff,f.dst+1,0x2000003f].map(hex).join(" "));
            continue;
        }
        assert.equal(p.length,1,"only the proved bank is admitted");
        assert.equal(p[0].dest,f.dst);
        assert(p[0].instructions.some(x=>x.offset===f.target&&!x.thumb));
        assert.deepEqual(p[0].guardedCalls,[{offset:f.site,reg:3,baseAddress:f.dst+f.baseOff,
            literalOffset:f.poolOff,target:f.actual,loadRegisters:[2,5],condition:0}]);
        const mutate=(off,word)=>{const image=Buffer.from(f.rom);image.writeUInt32LE(word>>>0,f.start+off);return image;};
        const word=f.rom.readUInt32LE(f.start+f.site);
        for(const image of [mutate(f.site-4,0x028f3020),mutate(f.site,word^0x200000),
                            mutate(f.site,word^0x400000),mutate(f.site,word|(1<<3)),mutate(f.site,word^0x10000),
                            mutate(f.poolOff,f.dst+f.poolOff),mutate(f.poolOff,f.dst+f.poolOff-8),
                            mutate(f.poolOff,f.dst+f.target+1),
                            mutate(f.site-4,0xe28f3021),mutate(f.site,word|(1<<13))]){
            assert(classify(image,bank,true).findings.length);
            assert.equal(installable(image).length,0);
        }
        const branchOff=56,intruder=mutate(branchOff,0xea000000|(((f.site-branchOff-8)>>2)&0xffffff));
        for(const roots of [[f.dst|1,f.dst+branchOff],[f.dst+branchOff,f.dst|1]])
            assert(classify(intruder,{...bank,entryPoints:roots},true).findings.length);
        const dataUser=56,data=mutate(dataUser,0xe51f2000|(dataUser+8-f.target));
        data.writeUInt32LE(0xe12fff1e,f.start+dataUser+4);
        for(const roots of [[f.dst|1,f.dst+dataUser],[f.dst+dataUser,f.dst|1]])
            assert(classify(data,{...bank,entryPoints:roots},true).findings.some(s=>s.includes("solapa")||s.includes("incompatibles")));
        const d=fs.mkdtempSync(path.join(tmp,"case-")),cart=path.join(d,"fixture.gba"),
            gen=path.join(d,"gen"),classes=path.join(d,"classes");
        fs.writeFileSync(cart,f.rom);
        run(process.execPath,["tools/recompiler.js",cart,"180","--java-dir",gen,"--profile","tools/profile-empty.json",
            "--no-cartridge","--irq-bootstrap","--audit",path.join(d,"audit.json")]);
        const audited=JSON.parse(fs.readFileSync(path.join(d,"audit.json"),"utf8")).coverage.codeDomains.installedBanks;
        assert.equal(audited.banks,1);assert.equal(audited.missingStaticCandidates,0);
        assert(audited.byTransfer["guarded-indirect"]>=1);
        const native=oracle?run(oracle,[cart,hex(f.dst+f.target)]):null;
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),check]);
        const result=run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.CopiedArmLdmRegistersPcProbe",hex(f.dst),hex(f.target),String(f.site),String(f.baseOff),String(f.poolOff)]);
        const expected=[f.mark,f.dst+f.baseOff,f.dst+1,0x2000003f].map(hex).join(" ");
        assert.equal(result,expected,"detached "+hex(f.dst));
        if(oracle)assert.equal(native,expected,"native "+hex(f.dst));
    }
    console.log(process.env.BANK_BASELINE?"BASELINE rejects 8 banks that stock mGBA executes":
        "PASS 8 cold copied multi-register ARM LDM PC (IA/IB/DA/DB), 112 structural and 16 live refusals"+(oracle?"; 8 stock mGBA installs matched":""));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}

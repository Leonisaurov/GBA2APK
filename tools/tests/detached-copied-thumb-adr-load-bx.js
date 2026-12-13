"use strict";
// Cold CpuSet installation; a Thumb ADR and offset LDR establish a local live table-word BX target.
// Optional stock mGBA oracle: copied-thumb-shifted-add-pc-mgba.c
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process"),{classify,installable}=require("../cpuset-bank-audit");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-copied-thumb-adr-load-bx-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java",
    oracle=process.argv[2]&&path.resolve(process.argv[2]),ROM=0x08000000;
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:90000,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const hex=n=>(n>>>0).toString(16).padStart(8,"0");
function fixture(id,copy,wrapper,start,dst){
    const rom=Buffer.alloc(0x40100,255),h=(p,x)=>rom.writeUInt16LE(x,p),w=(p,x)=>rom.writeUInt32LE(x>>>0,p);
    const load=id?24:0,site=load+4,poolOff=id?44:40,reg=3,target=id?12:24,
        mark=0x66+id,ret=copy+14,actual=dst+target+id,baseOff=poolOff-(id?8:4);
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
    if(id)h(start,0xe000|((load-4)>>1));
    h(start+load,0xa200|((baseOff-((load+4)&~3))>>2)); // ADR r2,table
    h(start+load+2,0x6813|((poolOff-baseOff)<<4)); // LDR r3,[r2,#4 or #8]
    h(start+site,0x4700|reg<<3); // BX r3
    h(start+site+2,0x24ee);
    if(id){h(start+target,0x2000|mark);h(start+target+2,0x4770);}
    else{w(start+target,0xe3a00000|mark);w(start+target+4,0xe12fff1e);}
    w(start+poolOff,actual);
    return {rom,site,reg,target,mark,start,dst,load,actual,baseOff,poolOff};

}
const probe=`
package com.gba2apk.game;
final class CopiedThumbAdrLoadBxProbe {
    public static void main(String[] a){
        int base=Integer.parseUnsignedInt(a[0],16),delta=Integer.parseUnsignedInt(a[1],16),
            site=Integer.parseInt(a[2]),reg=Integer.parseInt(a[3]),pool=base+Integer.parseInt(a[4]),tag=Integer.parseInt(a[5]),table=base+Integer.parseInt(a[6]);
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not a detached Java build");
        g.stepFrame(700000);
        if(g.R[7]!=0x49||g.R[reg]!=g.R[3])throw new AssertionError("wrong copied return or high register");
        g.requireStartupCode(base+delta,2);
        System.out.printf("%08x %08x %08x %08x%n",g.R[0],g.R[3],g.R[4],g.CPSR&0xf000003f);
        int actual=g.R[3];
        int flags=0xf000003f;
        java.util.List<Integer> reads=new java.util.ArrayList<Integer>();
        g.wordObserver=(read,address,value)->{if(read)reads.add(address);};
        for(int value:new int[]{actual,actual^1,(actual+2)&~1,actual+4}){
            g.ww(pool,value);reads.clear();g.CPSR=flags;g.R[15]=base+site-4;
            for(int n=0;g.R[15]!=base+site&&n<2;n++)if(Program.run(g,g.R[15]|1)<=0)
                throw new AssertionError("missing literal or adjustment producer");
            if(g.R[2]!=table||g.R[reg]!=value||g.CPSR!=flags||g.R[15]!=base+site||
                !reads.equals(java.util.Arrays.asList(pool)))
                throw new AssertionError("ADR/LDR must retain the relocated base, live memory and flags");
            if(value==actual){
                if(Program.run(g,(base+site)|1)<=0||g.R[15]!=base+delta||g.CPSR!=(tag==0?flags&~32:flags)||reads.size()!=1)
                    throw new AssertionError("BX must use the proved mode and preserve flags");
                continue;
            }
            boolean refused=false;
            try{Program.run(g,(base+site)|1);}catch(IllegalStateException ex){refused=ex.getMessage().contains("destino de llamada RAM no comprobado");}
            if(!refused||g.R[15]!=base+site||g.CPSR!=flags||reads.size()!=1)
                throw new AssertionError("modified alias changed PC or ISA before validation");
        }
    }
}
`;
try{
    const check=path.join(tmp,"CopiedThumbAdrLoadBxProbe.java");fs.writeFileSync(check,probe);
    const baseline=!!process.env.BANK_BASELINE;
    for(const loc of [[0,0x220,0x340,0x400,0x03002100],[1,0x280,0x200,0x580,0x02002c00]])
      {
        const f=fixture(...loc),bank={source:ROM+f.start,dest:f.dst,bytes:64,entryPoints:[f.dst|1]},
            p=installable(f.rom),expected=[f.mark,f.actual,f.dst+1,0x3f].map(hex).join(" ");
        if(baseline){
            assert.equal(p.length,0,"baseline must reject ADR-load BX");
            assert(oracle,"baseline needs stock mGBA");
            const cart=path.join(tmp,"baseline.gba");fs.writeFileSync(cart,f.rom);
            assert.equal(run(oracle,[cart,hex(f.dst+f.target)]),expected);
            continue;
        }
        assert.equal(p.length,1,"only the proved bank is admitted");
        assert.equal(p[0].dest,f.dst);
        assert(p[0].instructions.some(x=>x.offset===f.target&&x.thumb===!!loc[0]));
        assert(!p[0].instructions.some(x=>x.offset===f.site+2));
        assert.deepEqual(p[0].guardedCalls,[{offset:f.site,reg:f.reg,target:f.actual}]);
        const mutate=(off,word,width=2)=>{
            const image=Buffer.from(f.rom);
            if(width===4)image.writeUInt32LE(word>>>0,f.start+off);
            else image.writeUInt16LE(word,f.start+off);
            return image;
        };
        for(const image of [mutate(f.load,0x4600),mutate(f.load,0x4aff),mutate(f.load+2,0x3205),
                            mutate(f.site,0x4720),mutate(f.poolOff,f.dst+f.poolOff,4),
                            mutate(f.poolOff,f.dst+64,4),mutate(f.poolOff,f.dst+f.load+2,4),
                            mutate(f.poolOff,0x80000000,4)]){
            assert(classify(image,bank,true).findings.length);
            assert.equal(installable(image).length,0);
        }
        for(const offset of [f.site-2,f.site]){
            const branchOff=56,branch=0xe000|(((offset-branchOff-4)>>1)&2047);
            for(const roots of [[f.dst|1,(f.dst+branchOff)|1],[(f.dst+branchOff)|1,f.dst|1]])
                assert(classify(mutate(branchOff,branch),{...bank,entryPoints:roots},true).findings.length);
        }
        const dataUser=loc[0]?4:16,data=mutate(dataUser,0x4a00|(((f.target&~3)-(dataUser+4))>>2));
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
        const result=run(java,["-Xmx96m","-XX:-UsePerfData","-cp",classes,"com.gba2apk.game.CopiedThumbAdrLoadBxProbe",hex(f.dst),hex(f.target),String(f.site),String(f.reg),String(f.poolOff),String(loc[0]),String(f.baseOff)]);
        assert.equal(result,expected,"detached "+hex(f.dst));
        if(oracle)assert.equal(native,expected,"native "+hex(f.dst));
    }
    console.log(baseline?"BASELINE rejects 2 local Thumb ADR-load BX banks executed by mGBA":
        "PASS 2 cold copied Thumb ADR-load BX banks in Java; 28 structural and 6 live mutation refusals"+(oracle?"; 2 native mGBA installs matched":""));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}

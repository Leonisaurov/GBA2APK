"use strict";
// Cold CpuSet installation; ARM BX through a live literal with its interworking tag forced by ORR/BIC.
// Optional stock mGBA oracle: copied-thumb-shifted-add-pc-mgba.c
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process"),{classify,installable}=require("../cpuset-bank-audit");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-copied-arm-tag-literal-bx-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java",
    oracle=process.argv[2]&&path.resolve(process.argv[2]),ROM=0x08000000;
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:90000,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const hex=n=>(n>>>0).toString(16).padStart(8,"0");
function fixture(id,copy,wrapper,start,dst,taken){
    const rom=Buffer.alloc(0x40100,255),h=(p,x)=>rom.writeUInt16LE(x,p),w=(p,x)=>rom.writeUInt32LE(x>>>0,p);
    const site=28,target=40+id*4,mark=taken?0x66+id:0x42,ret=copy+14,poolOffset=id?8:48,
        raw=dst+target+id,source=id?8:5;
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
    h(start,0x4778);w(start+4,branch(4,16));
    w(start+16,0xe3500001);
    const load=site-8,offset=poolOffset-(load+8);
    w(start+load,(offset>=0?0xe59f0000:0xe51f0000)|(source<<12)|Math.abs(offset));
    w(start+site-4,(id?0xe3803001:0xe3c03001)|(source<<16));
    w(start+site,0x012fff13); // BXEQ r3
    w(start+site+4,0xe3a00042);w(start+site+8,0xe12fff1e);
    if(id){h(start+target,0x2000|mark);h(start+target+2,0x4770);}
    else{w(start+target,0xe3a00000|mark);w(start+target+4,0xe12fff1e);}
    w(start+poolOffset,raw^1);
    return {rom,load,site,target,mark,start,dst,poolOffset,raw,source,taken};
}
const probe=`
package com.gba2apk.game;
final class CopiedArmTagLiteralBxProbe {
    public static void main(String[] a){
        int base=Integer.parseUnsignedInt(a[0],16),site=base+Integer.parseInt(a[1]),
            target=base+Integer.parseInt(a[2]),pool=base+Integer.parseInt(a[3]),load=base+Integer.parseInt(a[4]),tag=Integer.parseInt(a[5]),raw=target|tag;
        int source=Integer.parseInt(a[6]);
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        g.stepFrame(700000);
        if(g.R[7]!=0x49)throw new AssertionError("wrong cold route");
        g.requireStartupCode(target,4);
        System.out.printf("%08x %08x %08x %08x%n",g.R[0],g.R[3],g.R[4],g.CPSR&0xf000003f);
        for(int input:new int[]{raw,raw^1,target|2,target+4}){
            int val=(input&~1)|tag;
            g.ww(pool,input);g.CPSR=0x4000001f;g.R[15]=load;
            for(int i=0;i<2&&g.R[15]!=site;i++){
                int pc=g.R[15];
                if(pc!=load&&pc!=site-4||Program.run(g,pc)<=0)
                    throw new AssertionError("unproved producer PC");
            }
            if(g.R[3]!=val||g.R[source]!=input||g.R[15]!=site||g.CPSR!=0x4000001f)
                throw new AssertionError("literal load must retain the live word");
            if(val==raw){
                if(Program.run(g,site)<=0||g.R[15]!=target||g.CPSR!=(0x4000001f|(tag<<5)))
                    throw new AssertionError("BX did not select the proven mode");
            }else{
                boolean reject=false;
                try{Program.run(g,site);}catch(IllegalStateException e){reject=e.getMessage().contains("destino de llamada RAM");}
                if(!reject||g.R[15]!=site||g.CPSR!=0x4000001f)throw new AssertionError("invalid literal reached PC");
                {
                    g.CPSR=0x1f;
                    if(Program.run(g,site)<=0||g.R[15]!=site+4||g.CPSR!=0x1f)
                        throw new AssertionError("false predicate must not test the destination");
                }
            }
        }
        // A fabricated live post-producer tag cannot exchange ISA, even
        // though raw inputs differing only in the source tag normalize.
        g.R[3]=raw^1;g.R[15]=site;g.CPSR=0x4000001f;
        boolean refused=false;
        try{Program.run(g,site);}catch(IllegalStateException e){refused=e.getMessage().contains("destino de llamada RAM");}
        if(!refused||g.R[15]!=site||g.CPSR!=0x4000001f)
            throw new AssertionError("unproved live ISA tag reached PC");
    }
}
`;
try{
    const check=path.join(tmp,"CopiedArmTagLiteralBxProbe.java");fs.writeFileSync(check,probe);
    const baseline=!!process.env.BANK_BASELINE;
    for(const taken of [true,false])for(const loc of [[0,0x220,0x340,0x400,0x03002100],[1,0x280,0x200,0x580,0x02002c00]]){
        const f=fixture(...loc,taken),bank={source:ROM+f.start,dest:f.dst,bytes:64,entryPoints:[f.dst|1]},
            p=installable(f.rom);
        const expected=[f.mark,f.raw,f.dst+1,taken?0x2000003f:0x0000003f].map(hex).join(" ");
        if(baseline){
            assert.equal(p.length,0,"baseline must reject tag-forced local BX");
            assert(oracle,"baseline needs stock mGBA");
            const d=fs.mkdtempSync(path.join(tmp,"baseline-")),cart=path.join(d,"test.gba");
            fs.writeFileSync(cart,f.rom);
            assert.equal(run(oracle,[cart,hex(f.dst+(taken?f.target:f.site+4))]),expected);
            continue;
        }
        assert.equal(p.length,1,"only the proved bank is admitted");
        assert.equal(p[0].dest,f.dst);
        assert(p[0].instructions.some(x=>x.offset===f.target&&x.thumb===!!loc[0]));
        assert.deepEqual(p[0].guardedCalls,[{offset:f.site,reg:3,target:f.raw,condition:0}]);
        const mutate=(off,word)=>{const image=Buffer.from(f.rom);image.writeUInt32LE(word>>>0,f.start+off);return image;};
        const producer=f.rom.readUInt32LE(f.start+f.load);
        for(const image of [mutate(f.site,0x01b0f003),mutate(f.site,0x01a0f083),
                            mutate(f.load,producer&0x0fffffff),mutate(f.load,producer^0x1000),
                            mutate(f.poolOffset,f.dst+f.poolOffset),mutate(f.poolOffset,loc[0]?f.dst+64:f.dst+f.target+2)]){
            assert(classify(image,bank,true).findings.length);
            assert.equal(installable(image).length,0);
        }
        const arithmetic=f.rom.readUInt32LE(f.start+f.site-4);
        for(const word of [arithmetic&0x0fffffff,arithmetic|0x100000,arithmetic^0x10000,
                            arithmetic^0x1000,(arithmetic&0xffffff00)|0xff,arithmetic&0xffffff00]){
            const image=mutate(f.site-4,word);
            assert(classify(image,bank,true).findings.length);
            assert.equal(installable(image).length,0);
        }
        const bypass=mutate(56,0xea000000|(((f.site-4-56-8)>>2)&0xffffff));
        for(const roots of [[f.dst|1,f.dst+56],[f.dst+56,f.dst|1]])
            assert(classify(bypass,{...bank,entryPoints:roots},true).findings.length);
        const jump=56,late=mutate(jump,0xea000000|(((f.site-jump-8)>>2)&0xffffff));
        for(const roots of [[f.dst|1,f.dst+jump],[f.dst+jump,f.dst|1]])
            assert(classify(late,{...bank,entryPoints:roots},true).findings.length);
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
        assert(audited.byTransfer["guarded-indirect"]>=1);
        const native=oracle?run(oracle,[cart,hex(f.dst+(taken?f.target:f.site+4))]):null;
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),check]);
        const result=run(java,["-Xmx96m","-XX:-UsePerfData","-cp",classes,"com.gba2apk.game.CopiedArmTagLiteralBxProbe",hex(f.dst),String(f.site),String(f.target),String(f.poolOffset),String(f.load),String(loc[0]),String(f.source)]);
        assert.equal(result,expected,"detached "+hex(f.dst));
        if(oracle)assert.equal(native,expected,"native "+hex(f.dst));
    }
    console.log(baseline?"Baseline rejects 4 tag-forced local A32 BX banks executed by stock mGBA":
        "PASS 4 cold copied ARM tag-forced literal BX (EQ taken/untaken, ARM/Thumb), 72 structural and 12 runtime refusals"+
        (oracle?"; 4 native mGBA installs matched":""));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}

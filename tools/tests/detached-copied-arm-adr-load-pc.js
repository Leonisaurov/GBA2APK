"use strict";
// Cold CpuSet installation; an ADR register addresses a mutable local word.
// Optional stock mGBA oracle: copied-thumb-shifted-add-pc-mgba.c
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process"),{classify,installable}=require("../cpuset-bank-audit");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-copied-arm-adr-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java",
    oracle=process.argv[2]&&path.resolve(process.argv[2]),ROM=0x08000000;
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:90000,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const hex=n=>(n>>>0).toString(16).padStart(8,"0");
function fixture(id,copy,wrapper,start,dst,alias){
    const rom=Buffer.alloc(0x40100,255),h=(p,x)=>rom.writeUInt16LE(x,p),w=(p,x)=>rom.writeUInt32LE(x>>>0,p);
    const site=alias?16:12,target=28+4*id,poolOff=48,baseOff=id?52:44,
        mark=0x66+id,ret=copy+14,actual=dst+target;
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
    const adjust=alias===2?(id?-8:8):0;
    w(start+8,(alias?0xe28f5000:0xe28f3000)|(baseOff-adjust-16));
    if(alias===1)w(start+12,0xe1a03005);
    if(alias===2)w(start+12,id?0xe2453008:0xe2853008);
    w(start+site,(id?0x0513f004:0x0593f004)); // LDREQ PC,[R3,#±4]
    w(start+site+4,0xe3a00042);w(start+site+8,0xe12fff1e);
    w(start+target,0xe3a00000|mark);w(start+target+4,0xe12fff1e);
    w(start+poolOff,actual);
    return {rom,site,target,mark,start,dst,poolOff,actual,baseOff};
}
const probe=`
package com.gba2apk.game;
final class CopiedArmAdrLoadProbe {
    public static void main(String[] a){
        int base=Integer.parseUnsignedInt(a[0],16),target=Integer.parseUnsignedInt(a[1],16),
            site=base+Integer.parseInt(a[2]),baseAddr=base+Integer.parseInt(a[3]),pool=base+Integer.parseInt(a[4]);
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not a detached Java build");
        g.stepFrame(700000);
        if(g.R[7]!=0x49||g.R[3]!=baseAddr)throw new AssertionError("wrong installed return or ADR register");
        g.requireStartupCode(base+target,4);
        System.out.printf("%08x %08x %08x %08x%n",g.R[0],g.R[3],g.R[4],g.CPSR&0xf000003f);
        java.util.List<Integer> reads=new java.util.ArrayList<Integer>();
        g.wordObserver=(read,addr,value)->{if(read)reads.add(addr);};
        g.R[15]=site;g.CPSR=0x4000001f;
        if(Program.run(g,site)<=0||g.R[15]!=base+target||reads.size()!=1||reads.get(0)!=pool)
            throw new AssertionError("taken path did not read exactly one live word");
        g.R[15]=site;g.CPSR=0x1f;g.R[3]=0x04000000;reads.clear();
        if(Program.run(g,site)<=0||g.R[15]!=site+4||!reads.isEmpty())
            throw new AssertionError("untaken path must not touch a base, guard or bus");
        for(int bad=0;bad<2;bad++){
            g.R[15]=site;g.CPSR=0x4000001f;reads.clear();
            g.R[3]=bad==0?0x04000000:baseAddr;
            if(bad==1)g.ww(pool,(base+target)|1);
            boolean refused=false;
            try{Program.run(g,site);}catch(IllegalStateException ex){
                refused=ex.getMessage().contains(bad==0?"base de salto RAM":"destino de llamada RAM");
            }
            if(!refused||g.R[15]!=site||g.CPSR!=0x4000001f||reads.size()!=bad)
                throw new AssertionError("mutation reached bus/PC/ISA beyond proved boundary");
        }
    }
}
`;
try{
    const check=path.join(tmp,"CopiedArmAdrLoadProbe.java");fs.writeFileSync(check,probe);
    for(const alias of [0,1,2])for(const loc of [[0,0x220,0x340,0x400,0x03002100],[1,0x280,0x200,0x580,0x03002c00]]){
        const f=fixture(...loc,alias),bank={source:ROM+f.start,dest:f.dst,bytes:64,entryPoints:[f.dst|1]},
            p=installable(f.rom);
        assert.equal(p.length,1,"only the proved bank is admitted");
        assert.equal(p[0].dest,f.dst);
        assert(p[0].instructions.some(x=>x.offset===f.target&&!x.thumb));
        assert.deepEqual(p[0].guardedCalls,[{offset:f.site,reg:3,baseAddress:f.dst+f.baseOff,
            literalOffset:f.poolOff,target:f.actual,condition:0}]);
        const mutate=(off,word)=>{const image=Buffer.from(f.rom);image.writeUInt32LE(word>>>0,f.start+off);return image;};
        for(const image of [mutate(f.site-4,0x028f3020),mutate(f.site,0x05b3f004),
                            mutate(f.site,0x0592f004),mutate(f.poolOff,f.dst+f.poolOff),
                            mutate(f.poolOff,f.dst+f.target+1)]){
            assert(classify(image,bank,true).findings.length);
            assert.equal(installable(image).length,0);
        }
        if(alias){
            // Predicated, flag-setting, shifted, PC and wrong-source aliases
            // cannot carry the proof across the intermediate instruction.
            for(const copy of [0x01a03005,0xe1b03005,0xe1a03085,0xe1a0300f,0xe1a03004]){
                const image=mutate(f.site-4,copy);
                assert(classify(image,bank,true).findings.length);
                assert.equal(installable(image).length,0);
            }
            if(alias===2){
                for(const adjusted of [0x02853008,0xe2953008,0xe2853001,0xe2853c01,
                                       0xe2843008,0xe3853008,0xe285310f]){
                    const image=mutate(f.site-4,adjusted);
                    assert(classify(image,bank,true).findings.length);
                    assert.equal(installable(image).length,0);
                }
            }
            const bypass=mutate(56,0xea000000|(((f.site-4-56-8)>>2)&0xffffff));
            for(const roots of [[f.dst|1,f.dst+56],[f.dst+56,f.dst|1]])
                assert(classify(bypass,{...bank,entryPoints:roots},true).findings.length);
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
        const native=oracle?run(oracle,[cart,hex(f.dst+f.target)]):null;
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),check]);
        const result=run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.CopiedArmAdrLoadProbe",hex(f.dst),hex(f.target),String(f.site),String(f.baseOff),String(f.poolOff)]);
        const expected=[f.mark,f.dst+f.baseOff,f.dst+1,0x2000003f].map(hex).join(" ");
        assert.equal(result,expected,"detached "+hex(f.dst));
        if(oracle)assert.equal(native,expected,"native "+hex(f.dst));
    }
    console.log("PASS 6 cold ADR-fed ARM PC loads in Java (2 MOV, 2 ADD/SUB); 96 structural and 12 live mutation refusals"+(oracle?"; 6 native mGBA installs matched":""));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}

"use strict";
// Cold CpuSet installation; Thumb ADD PC through a high-register live literal displacement.
// Optional stock mGBA oracle: copied-thumb-shifted-add-pc-mgba.c
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process"),{classify,installable}=require("../cpuset-bank-audit");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-copied-thumb-high-lit-add-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java",
    oracle=process.argv[2]&&path.resolve(process.argv[2]),ROM=0x08000000;
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:90000,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const hex=n=>(n>>>0).toString(16).padStart(8,"0");
function fixture(id,copy,wrapper,start,dst){
    const rom=Buffer.alloc(0x40100,255),h=(p,x)=>rom.writeUInt16LE(x,p),w=(p,x)=>rom.writeUInt32LE(x>>>0,p);
    const site=id?28:14,target=id?8:36,mark=0x66+id,ret=copy+14,poolOffset=id?48:28,
        raw=(target-site-4+id)>>>0,reg=id?12:8;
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
    const b=(from,to)=>0xe000|(((to-from-4)>>1)&2047);
    h(start,b(0,site-4));
    h(start+site-4,0x4b00|((poolOffset-(site&~3))>>2)); // LDR R3,[PC,#imm]
    h(start+site-2,0x4698|(reg&7)); // MOV R8/R12,R3
    h(start+site,0x4487|(reg<<3)); // ADD PC,R8/R12
    h(start+target,0x2000|mark);h(start+target+2,0x4770);
    w(start+poolOffset,raw);
    return {rom,site,target,mark,start,dst,poolOffset,raw,reg};
}
const probe=`
package com.gba2apk.game;
final class CopiedThumbHighLitAddProbe {
    public static void main(String[] a){
        int base=Integer.parseUnsignedInt(a[0],16),site=base+Integer.parseInt(a[1]),
            target=base+Integer.parseInt(a[2]),pool=base+Integer.parseInt(a[3]),reg=Integer.parseInt(a[4]);
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        g.stepFrame(700000);
        if(g.R[7]!=0x49||g.R[3]!=g.R[reg])throw new AssertionError("wrong cold route");
        g.requireStartupCode(target,2);
        System.out.printf("%08x %08x %08x %08x%n",g.R[0],g.R[3],g.R[4],g.CPSR&0xf000003f);
        int delta=(target-site-4)&~1;
        for(int val:new int[]{delta,delta|1,delta+2,delta-2}){
            g.ww(pool,val);g.CPSR=0x4000003f;g.R[15]=site-4;
            int steps=0;
            while(g.R[15]<site&&steps++<2){
                if(Program.run(g,g.R[15]|1)<=0)throw new AssertionError("missing load or alias");
            }
            if(g.R[3]!=val||g.R[reg]!=val||g.R[15]!=site||g.CPSR!=0x4000003f)
                throw new AssertionError("literal load and high alias must retain live word and flags");
            g.R[3]=val+4; // The consuming ADD reads the live high register, not the old low one.
            if((val&~1)==delta){
                if(Program.run(g,site|1)<=0||g.R[15]!=target||g.CPSR!=0x4000003f)
                    throw new AssertionError("ADD PC did not keep Thumb");
            }else{
                boolean reject=false;
                try{Program.run(g,site|1);}catch(IllegalStateException e){reject=e.getMessage().contains("destino de llamada RAM");}
                if(!reject||g.R[15]!=site||g.CPSR!=0x4000003f)throw new AssertionError("invalid displacement reached PC");
            }
        }
    }
}
`;
try{
    const check=path.join(tmp,"CopiedThumbHighLitAddProbe.java");fs.writeFileSync(check,probe);
    for(const loc of [[0,0x220,0x340,0x400,0x03002100],[1,0x280,0x200,0x580,0x02002c00]]){
        const f=fixture(...loc),bank={source:ROM+f.start,dest:f.dst,bytes:64,entryPoints:[f.dst|1]},
            p=installable(f.rom);
        assert.equal(p.length,1,"only the proved bank is admitted");
        assert.equal(p[0].dest,f.dst);
        assert(p[0].instructions.some(x=>x.offset===f.target&&x.thumb));
        const delta=(f.raw&~1)>>>0;
        assert.deepEqual(p[0].guardedCalls,[{offset:f.site,reg:f.reg,targets:[delta,(delta|1)>>>0]}]);
        const mutate=(off,value,width=2)=>{
            const image=Buffer.from(f.rom);
            if(width===2)image.writeUInt16LE(value,f.start+off);
            else image.writeUInt32LE(value>>>0,f.start+off);
            return image;
        };
        const b=(from,to)=>0xe000|(((to-from-4)>>1)&2047);
        for(const image of [mutate(f.site-4,0x4a00|((f.poolOffset-(f.site&~3))>>2)),
                            mutate(f.site-2,0x4690|(f.reg&7)),
                            mutate(f.poolOffset,-f.site-6,4),mutate(f.poolOffset,64-f.site-4,4),
                            mutate(f.poolOffset,f.poolOffset-f.site-4,4),
                            mutate(f.poolOffset,-4,4),mutate(0,b(0,f.site)),mutate(0,b(0,f.site-2))]){
            assert(classify(image,bank,true).findings.length);
            assert.equal(installable(image).length,0);
        }
        const unrelated=mutate(0,0x4a0c); // The first load now reads another (untyped) pool.
        unrelated.writeUInt16LE(b(2,f.site-4),f.start+2);
        unrelated.writeUInt32LE(0xdeadbeef,f.start+52);
        assert.equal(classify(unrelated,bank,true).findings.length,0);
        assert.equal(installable(unrelated).length,0);
        const jump=56;
        for(const into of [f.site-2,f.site]){
            const late=mutate(jump,b(jump,into));
            for(const roots of [[f.dst|1,(f.dst+jump)|1],[(f.dst+jump)|1,f.dst|1]])
                assert(classify(late,{...bank,entryPoints:roots},true).findings.length);
        }
        const dataUser=4,data=mutate(dataUser,0x4a00|((f.target-8)>>2));
        data.writeUInt16LE(0x4770,f.start+dataUser+2);
        for(const roots of [[f.dst|1,(f.dst+dataUser)|1],[(f.dst+dataUser)|1,f.dst|1]])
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
        const native=oracle?run(oracle,[cart,hex(f.dst+f.target)]):null;
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),check]);
        const result=run(java,["-Xmx96m","-XX:-UsePerfData","-cp",classes,"com.gba2apk.game.CopiedThumbHighLitAddProbe",hex(f.dst),String(f.site),String(f.target),String(f.poolOffset),String(f.reg)]);
        const expected=[f.mark,f.raw,f.dst+1,0x0000003f].map(hex).join(" ");
        assert.equal(result,expected,"detached "+hex(f.dst));
        if(oracle)assert.equal(native,expected,"native "+hex(f.dst));
    }
    console.log("PASS 2 cold copied Thumb high-register literal ADD PC; 30 structural and 4 runtime refusals, plus same-halfword low-bit alternatives"+(oracle?"; 2 native mGBA installs matched":""));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}

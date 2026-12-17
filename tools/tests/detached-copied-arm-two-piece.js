"use strict";
// Cold CpuSet installation; ARM conditional two-piece ADR transfer.
// Optional stock mGBA oracle: copied-thumb-shifted-add-pc-mgba.c
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process"),{classify,installable}=require("../cpuset-bank-audit");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-copied-arm-two-piece-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java",
    oracle=process.argv[2]&&path.resolve(process.argv[2]),ROM=0x08000000;
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:90000,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const hex=n=>(n>>>0).toString(16).padStart(8,"0");
function fixture(id,copy,wrapper,start,dst,width){
    const rom=Buffer.alloc(0x40100,255),h=(p,x)=>rom.writeUInt16LE(x,p),w=(p,x)=>rom.writeUInt32LE(x>>>0,p);
    const site=24,target=id?8:36,mark=0x66+id,ret=copy+16,baseOffset=id?32:20,
        raw=dst+baseOffset,condition=id?1:0;
    let pool=copy+24;
    const literal=(p,rd,x)=>{h(p,0x4800|rd<<8|((pool-((p+4)&~3))>>2));w(pool,x);pool+=4;};
    const branch=(at,to)=>0xea000000|((to-at-8)>>2&0xffffff);
    w(0,branch(0,0xc0));rom[0xb2]=0x96;
    w(0xc0,0xe59f0000);w(0xc4,0xe12fff10);w(0xc8,ROM+copy-11);
    literal(copy-12,0,ROM+start+1);
    h(copy-10,0x2102);h(copy-8,0x4249);h(copy-6,0x4008);
    literal(copy-4,1,dst);
    const ctrlAt=pool,copiedBytes=width===2&&id?62:64,control=width===4?0x04000010:copiedBytes/2;
    literal(copy-2,2,control);
    const d=wrapper-copy-4;
    h(copy,0xf000|(d>>12&2047));h(copy+2,0xf800|(d>>1&2047));
    h(copy+4,0x461e); // Save the SWI's R3 before preparing LR and entering the installed bank.
    literal(copy+6,3,ROM+ret+1);h(copy+8,0x469e);literal(copy+10,4,dst+1);
    h(copy+12,0x2001);h(copy+14,0x4720);h(ret,0x2749);h(ret+2,0xe7fe);
    h(wrapper,0xdf0b);h(wrapper+2,0x4770);
    rom.fill(0xff,start,start+64);
    h(start,0x4778);w(start+4,branch(4,16));
    w(start+16,0xe3500000|(id?0:1)); // CMP R0,#(0 or 1)
    const first=baseOffset-(site+4),second=target-baseOffset;
    const field=n=>id?0xf00|(Math.abs(n)>>2):Math.abs(n); // alternate rotated immediate encoding
    w(start+site-4,(first>=0?0xe28f3000:0xe24f3000)|field(first));
    w(start+site,condition<<28|(second>=0?0x0283f000:0x0243f000)|field(second));
    w(start+site+4,0xe3a00042);w(start+site+8,0xe12fff1e);
    w(start+target,0xe3a00000|mark);w(start+target+4,0xe12fff1e);
    return {rom,site,target,mark,start,dst,baseOffset,raw,condition,ctrlAt,control,width,copiedBytes};

}
const probe=`
package com.gba2apk.game;
final class CopiedArmTwoPieceProbe {
    public static void main(String[] a){
        int bytes=Integer.parseInt(a[8]),base=Integer.parseUnsignedInt(a[0],16),site=base+Integer.parseInt(a[1]),
            target=base+Integer.parseInt(a[2]),expectedBase=base+Integer.parseInt(a[3]),
            cond=Integer.parseInt(a[4]),taken=cond==0?0x4000001f:0x1f,notTaken=taken^0x40000000;
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        g.ww(base-4,0x0123abcd);g.wh(base+bytes,0x5678);
        g.stepFrame(700000);
        if(g.R[7]!=0x49)throw new AssertionError("wrong cold route");
        g.requireStartupCode(target,4);
        if((g.R[2]&0x04000000)==0&&g.R[6]!=0x170)throw new AssertionError("missing halfword SWI R3 result");
        if(g.rw(base-4)!=0x0123abcd||g.rh(base+bytes)!=0x5678)
            throw new AssertionError("copy touched a neighboring word");
        int savedR0=g.R[0],savedR1=g.R[1],savedR2=g.R[2],savedLR=g.R[14];
        g.R[0]=Integer.parseUnsignedInt(a[5],16);g.R[1]=base;g.R[14]=Integer.parseUnsignedInt(a[6],16);
        g.R[2]=Integer.parseUnsignedInt(a[7],16);
        if(NativeCpuSetBank.copy0(g))throw new AssertionError("wrong width accepted by exact receipt");
        if((savedR2&0x04000000)==0){
            int savedSP=g.R[13];
            g.R[2]=savedR2;g.R[13]=base+16;
            if(NativeCpuSetBank.copy0(g))throw new AssertionError("relocated BIOS stack accepted");
            g.R[13]=savedSP;
        }
        g.R[0]=savedR0;g.R[1]=savedR1;g.R[2]=savedR2;g.R[14]=savedLR;
        System.out.printf("%08x %08x %08x %08x%n",g.R[0],g.R[3],g.R[4],g.CPSR&0xf000003f);
        g.CPSR=taken;g.R[15]=site-4;
        if(Program.run(g,site-4)<=0||g.R[3]!=expectedBase||g.R[15]!=site||
                Program.run(g,site)<=0||g.R[15]!=target||g.CPSR!=taken)
            throw new AssertionError("guest ADR and conditional jump must keep ARM");
        for(int val:new int[]{expectedBase+4,expectedBase|1}){
            g.R[3]=val;g.CPSR=taken;g.R[15]=site;
            boolean reject=false;
            try{Program.run(g,site);}catch(IllegalStateException e){reject=e.getMessage().contains("destino de llamada RAM");}
            if(!reject||g.R[15]!=site||g.CPSR!=taken)throw new AssertionError("unexpected base reached PC");
            g.CPSR=notTaken;
            if(Program.run(g,site)<=0||g.R[15]!=site+4||g.CPSR!=notTaken)
                throw new AssertionError("false predicate must not guard the base");
        }
    }
}
`;
try{
    const check=path.join(tmp,"CopiedArmTwoPieceProbe.java");fs.writeFileSync(check,probe);
    for(const loc of [[0,0x220,0x340,0x400,0x03002100,4],[1,0x280,0x200,0x580,0x03002c00,4],
                       [0,0x220,0x340,0x400,0x0203ffc0,2],[1,0x280,0x200,0x580,0x03007dc0,2]]){
        const f=fixture(...loc),bank={source:ROM+f.start,dest:f.dst,bytes:64,entryPoints:[f.dst|1]},
            p=installable(f.rom);
        assert.equal(p.length,1,"only the proved bank is admitted");
        assert.deepEqual([p[0].dest,p[0].bytes,p[0].control],[f.dst,f.copiedBytes,f.control]);
        if(f.width===2){
            for(const ctrl of [f.control|0x01000000,f.control|0x00200000,8,34]){
                const bad=Buffer.from(f.rom);bad.writeUInt32LE(ctrl,f.ctrlAt);
                assert.equal(installable(bad).length,0,"fill, reserved, truncated, or bank-crossing copy");
            }
        }
        assert(p[0].instructions.some(x=>x.offset===f.target&&!x.thumb));
        assert.deepEqual(p[0].guardedCalls,[{offset:f.site,reg:3,target:f.raw,condition:f.condition}]);
        const mutate=(off,word)=>{const image=Buffer.from(f.rom);image.writeUInt32LE(word>>>0,f.start+off);return image;};
        const producer=f.rom.readUInt32LE(f.start+f.site-4),consumer=f.rom.readUInt32LE(f.start+f.site),
            pred=f.condition<<28;
        for(const image of [mutate(f.site,consumer|0x00100000),mutate(f.site,(consumer&0xfffff000)|1),
                            mutate(f.site-4,producer&0x0fffffff),mutate(f.site-4,producer^0x1000),
                            mutate(f.site,pred|0x0283f080),mutate(f.site,pred|0x03a0f004)]){
            assert(classify(image,bank,true).findings.length);
            assert.equal(installable(image).length,0);
        }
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
        const native=oracle?run(oracle,[cart,hex(f.dst+f.target),...(f.width===2?["00000170"]:[])]):null;
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),check]);
        const result=run(java,["-Xmx96m","-XX:-UsePerfData","-cp",classes,"com.gba2apk.game.CopiedArmTwoPieceProbe",hex(f.dst),String(f.site),String(f.target),String(f.baseOffset),String(f.condition),hex(ROM+f.start),hex(ROM+loc[1]+5),hex(f.width===2?0x04000010:32),String(f.copiedBytes)]);
        const expected=[f.mark,f.raw,f.dst+1,0x2000003f].map(hex).join(" ");
        assert.equal(result,expected,"detached "+hex(f.dst));
        if(oracle)assert.equal(native,expected,"native "+hex(f.dst));
    }
    console.log("PASS 4 cold copied ARM two-piece ADR; halfword and word width, WRAM bounds and exact receipts, plus false predicates"+(oracle?"; 4 native mGBA installs matched":""));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}

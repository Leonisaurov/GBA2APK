"use strict";
// Cold CpuSet installer with a source tag removed by BICS or paired shifts.
// Optional stock mGBA oracle: copied-thumb-shifted-add-pc-mgba.c
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process"),{inspect,installable}=require("../cpuset-bank-audit");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-cpuset-tag-clear-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java",
    oracle=process.argv[2]&&path.resolve(process.argv[2]),ROM=0x08000000;
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:90000,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const hex=n=>(n>>>0).toString(16).padStart(8,"0");
function fixture(id,copy,wrapper,start,dst,clear){
    const rom=Buffer.alloc(0x40100,255),h=(p,x)=>rom.writeUInt16LE(x,p),w=(p,x)=>rom.writeUInt32LE(x>>>0,p);
    const target=id?16:8,mark=0x66+id,ret=copy+14;
    let pool=copy+24;
    const literal=(p,rd,x)=>{h(p,0x4800|rd<<8|((pool-((p+4)&~3))>>2));w(pool,x);pool+=4;};
    const branch=(at,to)=>0xea000000|((to-at-8)>>2&0xffffff);
    w(0,branch(0,0xc0));rom[0xb2]=0x96;
    w(0xc0,0xe3a00000);w(0xc4,0xe2900000); // initialize carry explicitly
    w(0xc8,0xe59f0000);w(0xcc,0xe12fff10);w(0xd0,ROM+copy-11);
    literal(copy-12,0,ROM+start+1);
    clear.forEach((instruction,i)=>h(copy-10+i*2,instruction));
    literal(copy-4,1,dst);literal(copy-2,2,0x04000010);
    const d=wrapper-copy-4;
    h(copy,0xf000|(d>>12&2047));h(copy+2,0xf800|(d>>1&2047));
    literal(copy+4,3,ROM+ret+1);h(copy+6,0x469e);literal(copy+8,4,dst+1);
    h(copy+10,0x2001);h(copy+12,0x4720);h(ret,0x2749);h(ret+2,0xe7fe);
    h(wrapper,0xdf0b);h(wrapper+2,0x4770);
    rom.fill(0xff,start,start+64);
    h(start,0xe000|((target-4)>>1));
    h(start+target,0x2000|mark);h(start+target+2,0x4770);
    return {rom,target,mark,start,dst,copy,wrapper};
}
const probe=`
package com.gba2apk.game;
final class CpuSetTagClearProbe {
    public static void main(String[] a){
        int site=Integer.parseUnsignedInt(a[0],16);
        int source=Integer.parseUnsignedInt(a[1],16), dest=Integer.parseUnsignedInt(a[2],16),
            link=Integer.parseUnsignedInt(a[3],16);
        for(int i=0;i<4;i++){
            Game other=new Game(new byte[0]);
            other.R[0]=source+(i==0?1:0);other.R[1]=dest+(i==1?4:0);
            other.R[2]=0x04000010+(i==2?1:0);other.R[14]=link+(i==3?2:0);
            if(NativeCpuSetBank.copy0(other))throw new AssertionError("unproved live install accepted");
            boolean rejected=false;
            try{other.requireStartupCode(site,2);}catch(IllegalStateException e){rejected=e.getMessage().contains("todavía no preparada");}
            if(!rejected)throw new AssertionError("false installer published a bank");
        }
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        g.stepFrame(700000);
        if(g.R[7]!=0x49)throw new AssertionError("copied routine did not return");
        g.requireStartupCode(site,2);
        System.out.printf("%08x %08x %08x %08x%n",g.R[0],g.R[3],g.R[4],g.CPSR&0xf000003f);
    }
}
`;
try{
    const check=path.join(tmp,"CpuSetTagClearProbe.java");fs.writeFileSync(check,probe);
    for(const loc of [[0,0x220,0x340,0x400,0x03002100],[1,0x280,0x200,0x580,0x03002c00]])
      for(const clear of [[0x2101,0x4388,0x46c0],[0x0840,0x0040,0x46c0]]){
        const f=fixture(...loc,clear),p=installable(f.rom);
        assert.equal(p.length,1,"proved installer should be admitted");
        assert.equal(p[0].source,ROM+f.start);assert.equal(p[0].dest,f.dst);
        assert(p[0].instructions.some(x=>x.offset===f.target&&x.thumb));
        const mutate=(fn)=>{const b=Buffer.from(f.rom);fn(b);assert.equal(inspect(b,f.copy),null);
            assert.equal(installable(b).length,0);};
        const h=(b,a,x)=>b.writeUInt16LE(x,a),w=(b,a,x)=>b.writeUInt32LE(x>>>0,a);
        for(const fn of [
            b=>h(b,f.copy-10,clear[0]^1), // wrong mask/shift register
            b=>h(b,f.copy-8,clear[1]^8),
            b=>h(b,f.copy-6,0x3001), // set the tag again
            b=>w(b,f.copy+24,ROM+f.start), // no tagged producer
            b=>w(b,f.copy+28,0x03007ff0), // overlaps IRQ vector range
            b=>w(b,f.copy+32,0x05000010), // fill, not a code copy
            b=>h(b,f.wrapper,0xdf0c), // another SWI
            b=>w(b,f.copy+24,ROM+(f.copy-12)+1), // copy overlaps producer
        ])mutate(fn);
        const d=fs.mkdtempSync(path.join(tmp,"case-")),cart=path.join(d,"fixture.gba"),
            gen=path.join(d,"gen"),classes=path.join(d,"classes");
        fs.writeFileSync(cart,f.rom);
        run(process.execPath,["tools/recompiler.js",cart,"180","--java-dir",gen,"--profile","tools/profile-empty.json",
            "--no-cartridge","--irq-bootstrap","--audit",path.join(d,"audit.json")]);
        const audited=JSON.parse(fs.readFileSync(path.join(d,"audit.json"),"utf8")).coverage.codeDomains.installedBanks;
        assert.equal(audited.banks,1);
        assert.equal(audited.missingStaticCandidates,0);
        assert(audited.byTransfer["static-candidate"]>=1);
        const native=oracle?run(oracle,[cart,hex(f.dst+f.target)]):null;
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),check]);
        const result=run(java,["-Xmx96m","-XX:-UsePerfData","-cp",classes,"com.gba2apk.game.CpuSetTagClearProbe",hex(f.dst+f.target),hex(ROM+f.start),hex(f.dst),hex(ROM+f.copy+5)]);
        const expected=[f.mark,ROM+loc[1]+15,f.dst+1,0x3f].map(hex).join(" ");
        assert.equal(result,expected,"detached "+hex(f.dst));
        if(oracle)assert.equal(native,expected,"native "+hex(f.dst));
    }
    console.log("PASS 4 cold CpuSet tag-clear installers in Java; 32 structural and 16 live refusals"+(oracle?"; 4 native mGBA installs matched":""));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}

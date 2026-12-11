"use strict";
// Cold CpuSet installation; ARM register-shifted PC arithmetic.
// Optional stock mGBA oracle: copied-thumb-shifted-add-pc-mgba.c
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process"),{classify,installable}=require("../cpuset-bank-audit");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-copied-arm-shift-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java",
    oracle=process.argv[2]&&path.resolve(process.argv[2]),ROM=0x08000000;
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:90000,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const hex=n=>(n>>>0).toString(16).padStart(8,"0");
function fixture(id,copy,wrapper,start,dst,form){
    const rom=Buffer.alloc(0x40100,255),h=(p,x)=>rom.writeUInt16LE(x,p),w=(p,x)=>rom.writeUInt32LE(x>>>0,p);
    const [kind,shift,mov,delta,subtract]=form;
    const site=36,target=site+8+(subtract?-delta:delta),mark=0x66+id,ret=copy+14;
    const raw=(mov>>>8)&15,n=(mov&255),reg=(n>>>(raw*2)|n<<((32-raw*2)&31))>>>0;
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
    w(start+4,branch(4,24));
    w(start+24,0xe3500001); // CMP r0,#1, selected by the cold caller.
    w(start+28,0xe1a00000);w(start+site-4,0xe3a03000|mov);
    w(start+site,(subtract?0x004ff000:0x008ff000)|(shift<<7)|(kind<<5)|3); // ADD/SUBEQ pc,pc,r3,shift
    w(start+site+4,0xe3a00042);
    if(target!==site+8)w(start+site+8,0xe12fff1e);
    // Stop at the exact destination, then return to the Thumb caller.
    w(start+target,0xe3a00000|mark);w(start+target+4,0xe12fff1e);
    return {rom,site,target,mark,start,dst,reg};
}
const probe=`
package com.gba2apk.game;
final class CopiedArmShiftedPcProbe {
    public static void main(String[] a){
        int base=Integer.parseUnsignedInt(a[0],16),target=Integer.parseUnsignedInt(a[1],16),
            site=base+Integer.parseInt(a[2]);
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not a detached Java build");
        g.stepFrame(700000);
        if(g.R[7]!=0x49)throw new AssertionError("wrong installed return");
        g.requireStartupCode(base+target,4);
        System.out.printf("%08x %08x %08x %08x%n",g.R[0],g.R[3],g.R[4],g.CPSR&0xf000003f);
        g.R[15]=site;g.CPSR=0x1f;
        if(Program.run(g,site)<=0||g.R[15]!=site+4||g.CPSR!=0x1f)
            throw new AssertionError("false predicate must preserve flags and local fall-through");
    }
}
`;
try{
    const check=path.join(tmp,"CopiedArmShiftedPcProbe.java");fs.writeFileSync(check,probe);
    for(const loc of [[0,0x220,0x340,0x400,0x03002100],[1,0x280,0x200,0x580,0x03002c00]])
      for(const form of [[1,2,32,8],[1,0,32,0],[2,2,32,8],[2,26,0x102,-32],[3,30,2,8],[1,1,64,32,true]]){
        const f=fixture(...loc,form),bank={source:ROM+f.start,dest:f.dst,bytes:64,entryPoints:[f.dst|1]},
            p=installable(f.rom);
        assert.equal(p.length,1,"only the proved bank is admitted");
        assert.equal(p[0].dest,f.dst);
        assert(p[0].instructions.some(x=>x.offset===f.target&&!x.thumb));
        if(form[0]===1&&form[1]===2){
            const mutate=(off,word)=>{const image=Buffer.from(f.rom);image.writeUInt32LE(word>>>0,f.start+off);return image;};
            for(const image of [mutate(f.site-4,0x03a03020),mutate(f.site,0x008ff063), // RRX
                                mutate(f.site,0x008ff113),                           // register shift
                                mutate(f.site,0x009ff123),                           // restore SPSR
                                mutate(f.site-4,0xe3a030fc)]){                       // past bank
                assert(classify(image,bank,true).findings.length);
                assert.equal(installable(image).length,0);
            }
            const branchOff=60,intruder=mutate(branchOff,0xea000000|(((f.site-branchOff-8)>>2)&0xffffff));
            for(const roots of [[f.dst|1,f.dst+branchOff],[f.dst+branchOff,f.dst|1]])
                assert(classify(intruder,{...bank,entryPoints:roots},true).findings.length);
            const dataUser=12,data=mutate(dataUser,0xe59f2000|(f.target-dataUser-8));
            data.writeUInt32LE(0xe12fff1e,f.start+dataUser+4);
            for(const roots of [[f.dst|1,f.dst+dataUser],[f.dst+dataUser,f.dst|1]])
                assert(classify(data,{...bank,entryPoints:roots},true).findings.some(s=>s.includes("solapa")||s.includes("incompatibles")));
        }
        const d=fs.mkdtempSync(path.join(tmp,"case-")),cart=path.join(d,"fixture.gba"),
            gen=path.join(d,"gen"),classes=path.join(d,"classes");
        fs.writeFileSync(cart,f.rom);
        run(process.execPath,["tools/recompiler.js",cart,"180","--java-dir",gen,"--profile","tools/profile-empty.json",
            "--no-cartridge","--irq-bootstrap","--audit",path.join(d,"audit.json")]);
        const native=oracle?run(oracle,[cart,hex(f.dst+f.target)]):null;
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),check]);
        const result=run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.CopiedArmShiftedPcProbe",hex(f.dst),hex(f.target),String(f.site)]);
        const expected=[f.mark,f.reg,f.dst+1,0x2000003f].map(hex).join(" ");
        assert.equal(result,expected,"detached "+hex(f.dst));
        if(oracle)assert.equal(native,expected,"native "+hex(f.dst));
    }
    console.log("PASS 12 cold copied ARM shifted transfers and false predicates in Java; 18 structural refusals"+(oracle?"; 12 native mGBA installs matched":""));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}

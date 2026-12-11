"use strict";
// A locally materialized byte displacement is not a jump-table entry.
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    assert=require("node:assert/strict"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-thumb-add-pc-immediate-")),
    java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java",
    oracle=process.argv[2]&&path.resolve(process.argv[2]),base=0x08000000,sink=0x02000414,
    landed=0x65c83d12;
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:90000,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const hex=n=>(n>>>0).toString(16).padStart(8,"0");
const probe=`
package com.gba2apk.game;
final class ThumbAddPcImmediateProbe {
    public static void main(String[] args) {
        if (!Program.NO_CARTRIDGE) throw new AssertionError("detached Java required");
        int pc=Integer.parseUnsignedInt(args[0],16), reg=Integer.parseInt(args[1]);
        int target=Integer.parseUnsignedInt(args[2],16);
        int value=Integer.parseInt(args[3]), expected=Integer.parseUnsignedInt(args[4],16);
        Game g=new Game(new byte[0]);
        g.CPSR=0x300000ff; g.R[15]=pc;
        if(Program.run(g,pc|1)<=0||g.R[15]!=target||g.R[reg]!=value||g.CPSR!=expected)
            throw new AssertionError("original PC phase, flags, displacement or mode");
        if(Program.run(g,target|1)<=0||g.CPSR!=expected||Program.run(g,target&~1)>0)
            throw new AssertionError("missing Thumb block or wrong mode admitted");
        for(int i=0;i<3&&g.rw(0x02000414)==0;i++)
            if(Program.run(g,g.R[15]|1)<=0)throw new AssertionError("missing ordinary Thumb continuation");
        System.out.printf("%08x %08x%n",g.rw(0x02000414),g.CPSR);
    }
}
`;
const branch=(at,to)=>0xea000000|((to-at-8)>>2&0xffffff);
function fixture(start,site,reg,kind){
    const rom=Buffer.alloc(0x40100,255),w=(a,n)=>rom.writeUInt32LE(n>>>0,a),h=(a,n)=>rom.writeUInt16LE(n,a);
    const shifted=kind==="shifted"||kind==="overlarge-shift"||kind==="middle-entry";
    const source=reg^1,producer=site-(shifted?4:2),entry=["alternate-entry","middle-entry","known-data"].includes(kind)?producer-2:producer;
    const amount=kind==="overlarge-shift"?8:shifted?2:0,
          raw=kind==="odd"?0x43:kind==="zero"?0:shifted?0x14:0x40,
          immediate=raw<<amount,target=(site+4+immediate)&~1;
    w(0,branch(0,start));rom[0xb2]=0x96;
    w(start,0xe59f1000);w(start+4,0xe12fff11);w(start+8,base+entry+1);
    if(kind==="known-data")h(entry,0x4a00|(((target&~3)-((entry+4)&~3))>>2));
    else if(entry!==producer)h(entry,0xd000|((((kind==="middle-entry"?site-2:site)-entry-4)>>1)&255));
    h(producer,kind==="memory-base"?0x6800|(reg<<3)|reg:
      0x2000|((shifted||kind==="other-register"?source:reg)<<8)|raw);
    if(shifted)h(site-2,(amount<<6)|(source<<3)|reg);
    h(site,0x4487|(reg<<3)); // ADD PC,Rm
    // Near branch to an out-of-window Thumb block is fine; the unknown
    // register controls must not declare any statically proved ADD route.
    const loc=(target+0x102)&~3;
    h(target,0xe000|(((loc-target-4)>>1)&2047));
    h(loc,0x4901);h(loc+2,0x4a02);h(loc+4,0x6011);h(loc+6,0xe7fe);
    w(loc+8,landed);w(loc+12,sink);
    return {rom,entry,target,immediate,expected:kind==="zero"?0x700000ff:shifted?0x100000ff:0x300000ff};
}
try{
    const check=path.join(tmp,"ThumbAddPcImmediateProbe.java");fs.writeFileSync(check,probe);
    let positives=0, negatives=0;
    for(const [start,site,reg] of [[0xc0,0x200,3],[0x118,0x286,6]])
        for(const kind of ["plain","odd","shifted","zero","other-register","memory-base",
                           "alternate-entry","middle-entry","overlarge-shift","known-data"]){
            const ok=["plain","odd","shifted","zero"].includes(kind);
            const d=fs.mkdtempSync(path.join(tmp,"case-")),cart=path.join(d,"fixture.gba"),
                gen=path.join(d,"gen"),report=path.join(d,"audit.json"),classes=path.join(d,"classes");
            const f=fixture(start,site,reg,kind);
            fs.writeFileSync(cart,f.rom);
            const emit=(cap,out,audit)=>run(process.execPath,["tools/recompiler.js",cart,String(cap),"--profile",
                "tools/profile-empty.json","--java-dir",out,"--no-cartridge",...(audit?["--audit",audit]:[])]);
            emit(ok?2:32,path.join(d,"bounded"),report);
            const audit=JSON.parse(fs.readFileSync(report,"utf8")),origin=base+site;
            const edges=audit.coverage.missingRoutes.examples.filter(r=>r.site===origin&&r.kind==="thumb-add-pc-immediate");
            const indirect=audit.examples.indirect.some(r=>(r.site&~1)===origin&&r.kind==="dynamic");
            if(!ok){assert.equal(indirect,true,kind);assert.deepEqual(edges,[],kind);negatives++;continue;}
            assert.equal(indirect,false,"known ADD PC route");
            assert.deepEqual(edges,[{from:(base+f.entry)|1,site:origin,target:(base+f.target)|1,
                kind:"thumb-add-pc-immediate",condition:null,reason:"budget-truncated"}]);
            emit(32,gen,path.join(d,"full-audit.json"));
            const plain=path.join(d,"plain");emit(32,plain);
            for(const n of fs.readdirSync(gen))assert.deepEqual(fs.readFileSync(path.join(gen,n)),
                fs.readFileSync(path.join(plain,n)),"audit must not change lowering");
            const answer=hex(landed)+" "+hex(f.expected);
            if(oracle)assert.equal(run(oracle,[cart,hex(base+f.entry),hex(sink),"thumb"]),answer,"native "+kind);
            fs.unlinkSync(cart);fs.mkdirSync(classes);
            run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
                "-source","8","-target","8","-d",classes,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),check]);
            assert.equal(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.ThumbAddPcImmediateProbe",
                hex(base+f.entry),String(reg),hex(base+f.target),String(f.immediate),hex(f.expected)]),answer,"detached "+kind);
            positives++;
        }
    console.log(`PASS ${positives} detached Thumb ADD PC immediate results; ${negatives} declined proofs`+
        (oracle?`; ${positives} stock mGBA comparisons`:""));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}

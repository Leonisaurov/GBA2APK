"use strict";
// Two immutable words form a specific dispatch rather than a table.
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    assert=require("node:assert/strict"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-thumb-rom-word-field-")),
    java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java",
    oracle=process.argv[2]&&path.resolve(process.argv[2]),base=0x08000000,sink=0x02000414,
    landed=0x65c83d12;
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:90000,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const hex=n=>(n>>>0).toString(16).padStart(8,"0");
const probe=`
package com.gba2apk.game;
final class ThumbRomWordFieldProbe {
    public static void main(String[] args) {
        if (!Program.NO_CARTRIDGE) throw new AssertionError("detached Java required");
        int pc=Integer.parseUnsignedInt(args[0],16), fieldReg=Integer.parseInt(args[1]),
            baseReg=Integer.parseInt(args[2]), target=Integer.parseUnsignedInt(args[3],16),
            raw=Integer.parseUnsignedInt(args[4],16), holder=Integer.parseUnsignedInt(args[5],16),
            state=Integer.parseUnsignedInt(args[6],16), t=(state>>>5)&1;
        Game g=new Game(new byte[0]);
        g.CPSR=0x300000ff; g.R[15]=pc;
        if(Program.run(g,pc|1)<=0||g.R[15]!=target||g.R[fieldReg]!=raw||g.R[baseReg]!=holder||g.CPSR!=state)
            throw new AssertionError("original loads, registers, flags or mode");
        if(Program.run(g,target|t)<=0||g.CPSR!=state)
            throw new AssertionError("missing dispatch in correct ISA");
        System.out.printf("%08x %08x%n",g.rw(0x02000414),g.CPSR);
    }
}
`;
const branch=(at,to)=>0xea000000|((to-at-8)>>2&0xffffff);
function fixture(start,site,baseReg,fieldReg,layout,kind){
    const rom=Buffer.alloc(0x40100,255),w=(a,n)=>rom.writeUInt32LE(n>>>0,a),h=(a,n)=>rom.writeUInt16LE(n,a);
    const producer=site-4,entry=kind==="skip-first"||kind==="skip-deref"?producer-2:producer,
        mov=kind==="mov",thumb=kind!=="arm"&&kind!=="bit1-arm",offset=layout?4:0,
        dst=(layout?0x3fc:0x344)+(thumb&&layout?2:0),pool=site+0x5c&~3,cell=site+0x90&~3;
    const holder=kind==="ram"?0x02002400:base+cell+(kind==="unaligned"?1:0),
        effective=cell+offset,target=kind==="field-target"?effective:kind==="pool-target"?pool:dst,
        raw=base+target+(kind==="thumb"||kind==="bit1-arm"?(kind==="thumb"?1:2):0);
    w(0,branch(0,start));rom[0xb2]=0x96;
    w(start,0xe59f1000);w(start+4,0xe12fff11);w(start+8,base+entry+1);
    if(kind==="skip-first"||kind==="skip-deref")
        h(entry,0xd000|((((kind==="skip-first"?site-2:site)-entry-4)>>1)&255));
    h(producer,0x4800|(baseReg<<8)|((pool-((producer+4)&~3))>>2));
    h(site-2,(kind==="byte-field"?0x7800|(offset<<6):0x6800|((offset>>2)<<6))|(baseReg<<3)|fieldReg);
    h(site,(mov?0x4687:0x4700)|((kind==="wrong-rm"?fieldReg^1:fieldReg)<<3));
    const padding=thumb&&(dst&2)?2:0;
    if(thumb){
        const aligned=dst+padding;
        if(padding)h(dst,0x46c0);
        h(aligned,0x4901);h(aligned+2,0x4a02);h(aligned+4,0x6011);h(aligned+6,0xe7fe);
        w(aligned+8,landed);w(aligned+12,sink);
    }else{
        w(dst,0xe59f1008);w(dst+4,0xe59f2008);w(dst+8,0xe5821000);w(dst+12,0xeafffffe);
        w(dst+16,landed);w(dst+20,sink);
    }
    w(pool,holder);w(effective,raw);
    return {rom,entry,target,holder,raw,thumb,expected:thumb?0x300000ff:0x300000df};
}
try{
    const check=path.join(tmp,"ThumbRomWordFieldProbe.java");fs.writeFileSync(check,probe);
    let positives=0, negatives=0;
    for(const [start,site,baseReg,fieldReg,layout] of [[0xc0,0x200,3,5,0],[0x118,0x286,6,4,1]])
        for(const kind of ["arm","thumb","mov","skip-first","skip-deref","byte-field","wrong-rm",
                           "ram","unaligned","pool-target","field-target","bit1-arm"]){
            const ok=["arm","thumb","mov"].includes(kind);
            const d=fs.mkdtempSync(path.join(tmp,"case-")),cart=path.join(d,"fixture.gba"),
                gen=path.join(d,"gen"),report=path.join(d,"audit.json"),classes=path.join(d,"classes");
            const f=fixture(start,site,baseReg,fieldReg,layout,kind);
            fs.writeFileSync(cart,f.rom);
            const emit=(cap,out,audit)=>run(process.execPath,["tools/recompiler.js",cart,String(cap),"--profile",
                "tools/profile-empty.json","--java-dir",out,"--no-cartridge",...(audit?["--audit",audit]:[])]);
            emit(ok?2:32,path.join(d,"bounded"),report);
            const audit=JSON.parse(fs.readFileSync(report,"utf8")),origin=base+site;
            const edges=audit.coverage.missingRoutes.examples.filter(r=>r.site===origin&&r.kind==="thumb-rom-word-field");
            const indirect=audit.examples.indirect.some(r=>(r.site&~1)===origin&&r.kind==="dynamic");
            if(!ok){assert.equal(indirect,true,kind);assert.deepEqual(edges,[],kind);negatives++;continue;}
            assert.equal(indirect,false,"known field transfer");
            assert.deepEqual(edges,[{from:(base+f.entry)|1,site:origin,target:(base+f.target)|Number(f.thumb),
                kind:"thumb-rom-word-field",condition:null,reason:"budget-truncated"}]);
            emit(32,gen,path.join(d,"full-audit.json"));
            const plain=path.join(d,"plain");emit(32,plain);
            for(const n of fs.readdirSync(gen))assert.deepEqual(fs.readFileSync(path.join(gen,n)),
                fs.readFileSync(path.join(plain,n)),"audit must not change lowering");
            const answer=hex(landed)+" "+hex(f.expected);
            if(oracle)assert.equal(run(oracle,[cart,hex(base+f.entry),hex(sink),"thumb"]),answer,"native "+kind);
            fs.unlinkSync(cart);fs.mkdirSync(classes);
            run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
                "-source","8","-target","8","-d",classes,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),check]);
            assert.equal(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.ThumbRomWordFieldProbe",
                hex(base+f.entry),String(fieldReg),String(baseReg),hex(base+f.target),
                hex(f.raw),hex(f.holder),hex(f.expected)]),answer,"detached "+kind);
            positives++;
        }
    console.log(`PASS ${positives} detached Thumb ROM word field dispatch results; ${negatives} declined proofs`+
        (oracle?`; ${positives} stock mGBA comparisons`:""));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}

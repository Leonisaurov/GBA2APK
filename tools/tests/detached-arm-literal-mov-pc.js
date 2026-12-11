"use strict";
// A static literal can feed a mode-preserving ARM MOV PC only along
// the path that actually executes its adjacent, unconditional producer.
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    assert=require("node:assert/strict"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-arm-literal-mov-pc-")),
    java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java",
    oracle=process.argv[2]&&path.resolve(process.argv[2]),base=0x08000000,sink=0x02000414,
    landed=0x65c83d12,bypass=0x28e17f9b;
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:90000,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const hex=n=>(n>>>0).toString(16).padStart(8,"0");
const probe=`
package com.gba2apk.game;
final class ArmLiteralMovPcProbe {
    public static void main(String[] args) {
        if (!Program.NO_CARTRIDGE) throw new AssertionError("detached Java required");
        int pc=Integer.parseUnsignedInt(args[0],16), reg=Integer.parseInt(args[1]);
        int target=Integer.parseUnsignedInt(args[2],16);
        for(int state:new int[]{0x800000df,0x600000df}) {
            Game g=new Game(new byte[0]);
            g.CPSR=state; g.R[15]=pc;
            for(int i=0;i<4&&g.rw(0x02000414)==0;i++)
                if(Program.run(g,g.R[15])<=0) throw new AssertionError("missing generated ARM block");
            if((g.CPSR&0xf00000ff)!=state||g.R[reg]!=(target|1))
                throw new AssertionError("flags, ARM mode or original literal register");
            System.out.printf("%08x %08x%n",g.rw(0x02000414),g.CPSR&0xf00000ff);
        }
    }
}
`;
const branch=(at,to)=>0xea000000|((to-at-8)>>2&0xffffff);
const expect=conditional=>[`${hex(landed)} 800000df`,`${hex(conditional?bypass:landed)} 600000df`].join("\n");
const writeEndpoint=(w,p,value)=>{
    w(p,0xe59f1008);w(p+4,0xe59f2008);w(p+8,0xe5821000);w(p+12,branch(p+12,p+12));
    w(p+16,value);w(p+20,sink);
};
function fixture(site,pool,target,reg,condition,kind) {
    const rom=Buffer.alloc(0x40100,255),w=(a,n)=>rom.writeUInt32LE(n>>>0,a);
    const producer=site-4,entry=kind==="bypass-producer"?producer-4:producer,
        disp=pool-producer-8+(kind==="odd-source"?1:0),
        loadCond=kind==="predicated-producer"?0:14;
    w(0,branch(0,entry));rom[0xb2]=0x96;
    if(kind==="bypass-producer")w(entry,branch(entry,site)&0x0fffffff); // BEQ skips LDR
    writeEndpoint(w,site+4,bypass);
    writeEndpoint(w,target,landed);
    const raw=kind==="target-is-pool"?base+pool+1:kind==="ram-destination"?0x02000401:
        base+target+(kind==="unstable-bit1"?3:1);
    w(pool,raw);
    w(producer,(loadCond<<28)|0x051f0000|reg<<12|Math.abs(disp)|(disp>=0?0x00800000:0));
    w(site,(condition<<28)|0x01a0f000|(kind==="restore-spsr"?0x100000:0)|(kind==="wrong-rm"?reg^1:reg));
    return {rom,entry};
}
try{
    const check=path.join(tmp,"ArmLiteralMovPcProbe.java");fs.writeFileSync(check,probe);
    let positives=0, negatives=0;
    for(const [site,pool,target,reg] of [[0x200,0x320,0x294,3],[0x284,0x184,0x3b0,7]])
        for(const kind of ["al","ne","wrong-rm","predicated-producer","bypass-producer",
                           "restore-spsr","odd-source","target-is-pool","ram-destination","unstable-bit1","fallthrough-pool"]){
            const ok=kind==="al"||kind==="ne",condition=kind==="al"?14:1;
            const d=fs.mkdtempSync(path.join(tmp,"case-")),cart=path.join(d,"fixture.gba"),
                gen=path.join(d,"gen"),report=path.join(d,"audit.json"),classes=path.join(d,"classes");
            const f=fixture(site,kind==="fallthrough-pool"?site+4:pool,target,reg,condition,kind);
            fs.writeFileSync(cart,f.rom);
            const emit=(cap,out,audit)=>run(process.execPath,["tools/recompiler.js",cart,String(cap),"--profile",
                "tools/profile-empty.json","--java-dir",out,"--no-cartridge",...(audit?["--audit",audit]:[])]);
            emit(ok?1:32,path.join(d,"bounded"),report);
            const audit=JSON.parse(fs.readFileSync(report,"utf8")),origin=base+site;
            const pred=audit.coverage.indirectTransfers.predicatedArm.examples.some(x=>x.site===origin);
            const edges=audit.coverage.missingRoutes.examples.filter(r=>r.site===origin&&r.kind==="rom-literal-mov-pc");
            if(!ok){assert.equal(pred,true,kind);assert.deepEqual(edges,[],kind);negatives++;continue;}
            assert.equal(pred,false,"known predicated route");
            assert.deepEqual(edges,[{from:base+f.entry,site:origin,target:base+target,kind:"rom-literal-mov-pc",
                condition,reason:"budget-truncated"}]);
            emit(32,gen,path.join(d,"full-audit.json"));
            const plain=path.join(d,"plain");emit(32,plain);
            for(const n of fs.readdirSync(gen))assert.deepEqual(fs.readFileSync(path.join(gen,n)),
                fs.readFileSync(path.join(plain,n)),"audit must not change lowering");
            const answer=expect(condition!==14);
            if(oracle)assert.equal(run(oracle,[cart,hex(base+f.entry),hex(sink)]),answer,"native "+kind);
            fs.unlinkSync(cart);fs.mkdirSync(classes);
            run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
                "-source","8","-target","8","-d",classes,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),check]);
            assert.equal(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.ArmLiteralMovPcProbe",
                hex(base+f.entry),String(reg),hex(base+target)]),answer,"detached "+kind);
            positives+=2;
        }
    console.log(`PASS ${positives} detached LDR literal → ARM MOV PC results; ${negatives} declined proofs`+
        (oracle?`; ${positives} stock mGBA comparisons`:""));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}

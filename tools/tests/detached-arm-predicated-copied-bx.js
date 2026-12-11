"use strict";
// An exact address copy proves only the rooted source, not a late BX entry.
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    assert=require("node:assert/strict"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-arm-predicated-copy-")),
    java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java",
    oracle=process.argv[2]&&path.resolve(process.argv[2]),base=0x08000000,sink=0x02000414,
    landed=0x65c83d12,bypass=0x28e17f9b;
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:90000,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const hex=n=>(n>>>0).toString(16).padStart(8,"0");
const probe=`
package com.gba2apk.game;
final class ArmPredicatedCopiedBxProbe {
    public static void main(String[] args) {
        if (!Program.NO_CARTRIDGE) throw new AssertionError("detached Java required");
        int pc=Integer.parseUnsignedInt(args[0],16), reg=Integer.parseInt(args[1]);
        int target=Integer.parseUnsignedInt(args[2],16), thumb=Integer.parseInt(args[3]);
        if(args.length==5){
            int bx=Integer.parseUnsignedInt(args[4],16);
            Game g=new Game(new byte[0]);g.CPSR=0x800000df;g.R[15]=bx;g.R[reg]=0x02003401;
            if(Program.run(g,bx)<=0||g.R[15]!=0x02003400||g.CPSR!=0x800000ff||
                Program.run(g,0x02003401)>0)throw new AssertionError("late entry must use its live, unresolved register");
            System.out.println("late register retained");return;
        }
        for(int state:new int[]{0x800000df,0x600000df}){
            Game g=new Game(new byte[0]);g.CPSR=state;g.R[15]=pc;
            int expected=state==0x800000df?(state|(thumb<<5)):state;
            for(int i=0;i<5&&g.rw(0x02000414)==0;i++)
                if(Program.run(g,g.R[15]|((g.CPSR>>>5)&1))<=0)
                    throw new AssertionError("missing generated transfer");
            if(g.CPSR!=expected||g.R[reg]!=(target|thumb))
                throw new AssertionError("original live predicate, mode or register");
            System.out.printf("%08x %08x%n",g.rw(0x02000414),g.CPSR);
        }
    }
}
`;
const branch=(at,to)=>0xea000000|((to-at-8)>>2&0xffffff);
const expect=thumb=>[`${hex(landed)} ${thumb?"800000ff":"800000df"}`,`${hex(bypass)} 600000df`].join("\n");
const writeEndpoint=(w,p,value)=>{
    w(p,0xe59f1008);w(p+4,0xe59f2008);w(p+8,0xe5821000);w(p+12,branch(p+12,p+12));
    w(p+16,value);w(p+20,sink);
};
function fixture(site,tgt,reg,kind){
    const rom=Buffer.alloc(0x40100,255),w=(a,n)=>rom.writeUInt32LE(n>>>0,a),h=(a,n)=>rom.writeUInt16LE(n,a);
    const src=reg^1,producer=site-8,late=0x460,extra=["late","known-data","skip-producer"].includes(kind),
        entry=extra?producer-4:producer,thumb=kind==="thumb"||kind==="late",
        target=kind==="known-data"?tgt&~3:tgt&~(thumb?1:3),raw=target+Number(thumb),disp=raw-producer-8;
    assert(Math.abs(disp)<256);
    w(0,branch(0,entry));rom[0xb2]=0x96;
    if(kind==="late"){w(entry,branch(entry,late)&0x0fffffff);w(late,branch(late,site));}
    if(kind==="skip-producer")w(entry,branch(entry,site)&0x0fffffff);
    if(kind==="known-data"){
        const offset=target-entry-8;
        w(entry,(offset>=0?0xe59f2000:0xe51f2000)|Math.abs(offset));
    }
    w(producer,(kind==="predicated-producer"?0:0xe0000000)|
        (disp>=0?0x028f0000:0x024f0000)|src<<12|Math.abs(disp));
    w(site-4,(kind==="predicated-copy"?0x01a00000:0xe1a00000)|reg<<12|
        (kind==="shifted-copy"?0x80:0)|(kind==="wrong-source"?src^2:src));
    w(site,0x112fff10|reg);
    writeEndpoint(w,site+4,bypass);
    if(thumb){
        const pool=(target+20)&~3,load=(at,r,addr)=>h(at,0x4800|r<<8|((addr-((at+4)&~3))>>2));
        load(target,1,pool);load(target+2,2,pool+4);
        h(target+4,0x6011);h(target+6,0xe7fe);
        w(pool,landed);w(pool+4,sink);
    }else writeEndpoint(w,target,landed);
    return {rom,entry,target,thumb};
}
try{
    const check=path.join(tmp,"ArmPredicatedCopiedBxProbe.java");fs.writeFileSync(check,probe);
    let positives=0, negatives=0;
    for(const [site,tgt,reg] of [[0x204,0x2bc,3],[0x2c8,0x20e,7]])
        for(const kind of ["arm","thumb","late","known-data","skip-producer","predicated-producer",
                           "predicated-copy","shifted-copy","wrong-source"]){
            const ok=kind==="arm"||kind==="thumb",late=kind==="late",f=fixture(site,tgt,reg,kind);
            const d=fs.mkdtempSync(path.join(tmp,"case-")),cart=path.join(d,"fixture.gba"),
                gen=path.join(d,"gen"),report=path.join(d,"audit.json"),classes=path.join(d,"classes");
            fs.writeFileSync(cart,f.rom);
            const emit=(cap,out,audit)=>run(process.execPath,["tools/recompiler.js",cart,String(cap),"--profile",
                "tools/profile-empty.json","--java-dir",out,"--no-cartridge",...(audit?["--audit",audit]:[])]);
            emit(ok||late?1:32,path.join(d,"bounded"),report);
            const audit=JSON.parse(fs.readFileSync(report,"utf8")),origin=base+site;
            const open=r=>r.coverage.indirectTransfers.predicatedArm.examples.some(x=>x.site===origin);
            const edges=audit.coverage.missingRoutes.examples.filter(r=>r.site===origin&&r.kind==="arm-predicated-copied-adr-bx");
            if(!ok&&!late){assert.equal(open(audit),true,kind);assert.deepEqual(edges,[],kind);negatives++;continue;}
            assert.equal(open(audit),false,"known copied-source edge");
            assert.deepEqual(edges,[{from:base+f.entry,site:origin,target:(base+f.target)|Number(f.thumb),
                kind:"arm-predicated-copied-adr-bx",condition:1,reason:"budget-truncated"}]);
            assert(audit.coverage.missingRoutes.examples.some(e=>e.site===origin&&e.target===origin+4&&e.condition===0&&
                e.kind==="predicated-fallthrough"));
            const full=path.join(d,"full-audit.json");emit(32,gen,full);
            if(late){
                assert.equal(open(JSON.parse(fs.readFileSync(full,"utf8"))),true,"late independently decoded entry stays dynamic");
            }
            const plain=path.join(d,"plain");emit(32,plain);
            for(const n of fs.readdirSync(gen))assert.deepEqual(fs.readFileSync(path.join(gen,n)),
                fs.readFileSync(path.join(plain,n)),"audit must not change lowering");
            const answer=expect(f.thumb);
            if(oracle&&!late)assert.equal(run(oracle,[cart,hex(base+f.entry),hex(sink)]),answer,"native "+kind);
            fs.unlinkSync(cart);fs.mkdirSync(classes);
            run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
                "-source","8","-target","8","-d",classes,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),check]);
            const invoke=["-Xmx96m","-cp",classes,"com.gba2apk.game.ArmPredicatedCopiedBxProbe",
                hex(base+f.entry),String(reg),hex(base+f.target),String(Number(f.thumb))];
            if(late){
                assert.equal(run(java,[...invoke,hex(origin)]),"late register retained");
                negatives++;continue;
            }
            assert.equal(run(java,invoke),answer,"detached "+kind);
            positives+=2;
        }
    console.log(`PASS ${positives} detached ARM copied ADR → predicated BX results; ${negatives} declined proofs`+
        (oracle?`; ${positives} stock mGBA comparisons`:""));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}

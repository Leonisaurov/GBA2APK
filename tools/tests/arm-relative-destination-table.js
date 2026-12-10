"use strict";
const assert=require("node:assert/strict"),{inspect,findRooted}=require("../arm-relative-destination-table"),
    {buildLedger}=require("../typed-immutable-rom-ledger");
const B=0x08000000,u=x=>x>>>0;
const layouts=[
    {start:0x1c0,source:0x410,targets:[0x154,0x280],fallback:0x1a0,index:0,base:4,sc:1,out:5,ram:0x02000000,imm:0x402},
    {start:0x348,source:0x239,targets:[0x420,0x210,0x474],fallback:0x493,index:4,base:2,sc:10,out:6,ram:0x03000000,imm:0x403}
];
function armB(site,to,c){assert((to-site-8)%4===0);return u((c<<28)|0x0a000000|(((to-site-8)>>2)&0xffffff));}
function fixture(s){
    const rom=Buffer.alloc(0x620,0xff), data=(s.source+3)&~3,fallback=(s.fallback+3)&~3,
        n=s.targets.length, start=s.start, end=start+4*(2*n+4),
        w=(p,v)=>rom.writeUInt32LE(u(v),p),base=B+s.start,site=B+end;
    w(0,armB(0,start,14));rom[0xb2]=0x96;
    w(start,0xe3a00000|(s.base<<12)|s.imm);
    const cells=s.targets.map((to,i)=>{
        const at=start+4+8*i,literal=data+4*i,d=literal-at-8,value=u(to-end-8);
        assert(Math.abs(d)<0x1000);
        w(at,0xe51f0000|(s.sc<<12)|(d>=0?1<<23:0)|Math.abs(d));
        w(at+4,0xe5800000|(s.base<<16)|(s.sc<<12)|4*i);
        w(literal,value);w(to,0xe3a07040+i);w(to+4,0xeafffffe);
        return {address:B+literal,width:4,value};
    });
    w(end-12,0xe3500000|(s.index<<16)|(n-1));
    w(end-8,armB(end-8,fallback,8));w(fallback,0xeafffffe);
    w(end-4,0xe7900100|(s.base<<16)|(s.out<<12)|s.index);
    w(end,0xe08ff000|s.out);
    const claim={id:"offsets",owner:"synthetic table",type:"immutable-table",
        start:B+data,bytes:n*4,cells};
    const args={ingress:{root:B,complete:true,resetRooted:true,entryPredecessor:B,
        from:new Map(Array.from({length:2*n+5},(_,k)=>[base+4*k,new Set([k?base+4*(k-1):B])]))},
        stable:{from:base,to:site,table:s.ram,bytes:n*4,noAsyncGuestMutation:true},
        sourceClaims:new Map(cells.map(c=>[c.address,claim.id])),ledger:buildLedger(rom,{claims:[claim]})};
    return {rom,w,args,claim,site,end,fallback:B+fallback};
}
let passed=0,refused=0;
for(const spec of layouts){
    const a=fixture(spec), proof=inspect(a.rom,a.site,a.args);
    assert.deepEqual(proof,{admission:false,begin:B+spec.start,site:a.site,
        fallback:a.fallback,table:spec.ram,bytes:spec.targets.length*4,index:spec.index,state:"ARM",
        entries:spec.targets.map((target,slot)=>({slot,literal:a.claim.cells[slot].address,
            offset:target-a.end-8,target:B+target})),targets:spec.targets.map(target=>B+target)});
    assert(proof.entries.some(e=>e.offset<0)&&proof.entries.some(e=>e.offset>0));
    const options={stable:a.args.stable,sourceClaims:a.args.sourceClaims,ledger:a.args.ledger};
    const automatic=findRooted(a.rom,options);
    assert.deepEqual(automatic.targets,proof.targets);
    assert.deepEqual(automatic.edges.find(x=>x.from===B).to,[proof.begin]);
    assert.deepEqual(automatic.edges.find(x=>x.from===proof.site-8).to,[proof.site-4,proof.fallback]);
    assert.deepEqual(automatic.edges.find(x=>x.from===proof.site).to,proof.targets);
    for(const target of proof.targets){
        assert.deepEqual(automatic.edges.find(x=>x.from===target).to,[target+4]);
        assert.deepEqual(automatic.edges.find(x=>x.from===target+4).to,[target+4]);
    }
    const denyGraph=modify=>{
        const c=fixture(spec);modify(c);
        assert.equal(findRooted(c.rom,c.args),null);refused++;
    };
    denyGraph(c=>c.w(c.fallback-B,armB(c.fallback-B,spec.start+4,14)));
    denyGraph(c=>c.w(spec.targets[0],armB(spec.targets[0],c.end-4,14)));
    // Any tail's conditional alternate edge may re-enter the initializer.
    denyGraph(c=>c.w(spec.targets[0],armB(spec.targets[0],spec.start+4,1)));
    denyGraph(c=>c.w(spec.targets[0],armB(spec.targets[0],c.claim.start-B,14)));
    denyGraph(c=>c.w(spec.targets[0],0xe12fff13)); // unresolved BX
    denyGraph(c=>c.w(spec.targets[0],0xeb000003)); // unknown call
    denyGraph(c=>c.w(spec.targets[0],0xe3a0f03f)); // MOV into PC is not transparent
    denyGraph(c=>c.w(spec.targets[0],0xe3b07003)); // flags outside scoped tail
    denyGraph(c=>c.w(0,armB(0,spec.start+4,14)));
    denyGraph(c=>c.args.stable.noAsyncGuestMutation=false);
    passed++;
    const fails=change=>{
        const c=fixture(spec);change(c);
        assert.equal(inspect(c.rom,c.site,c.args),null);
        refused++;
    };
    fails(c=>c.args.ingress.complete=false);
    fails(c=>c.args.ingress.resetRooted=false);
    fails(c=>c.args.ingress.from.get(c.site-4).add(B+0x100));
    fails(c=>c.args.ingress.from.delete(c.site-12));
    fails(c=>c.w(0,armB(0,spec.start+4,14)));
    fails(c=>c.w(c.end-8,armB(c.end-8,c.fallback-B,2))); // unsigned >= is wrong
    fails(c=>c.w(c.end-8,armB(c.end-8,c.end,8))); // OOB enters dispatch
    fails(c=>c.w(c.end-12,0xe3500000|(spec.index<<16)|0x10));
    fails(c=>c.w(c.end-4,c.rom.readUInt32LE(c.end-4)^0x80)); // wrong scale
    fails(c=>c.w(c.end,0x108ff000|spec.out)); // conditional ADD
    fails(c=>c.w(spec.start+8,c.rom.readUInt32LE(spec.start+8)|4)); // hole + duplicate slot
    fails(c=>c.w(spec.start+8,c.rom.readUInt32LE(spec.start+8)|0x200000)); // writeback
    fails(c=>c.w(spec.start+4,c.rom.readUInt32LE(spec.start+4)^(1<<24))); // post-index source
    fails(c=>c.w(spec.start,0xe3a00000|(spec.base<<12)|0x602)); // uncanonical mirror
    fails(c=>c.args.stable.noAsyncGuestMutation=false); // IRQ/DMA interference
    fails(c=>c.args.stable.bytes+=4);
    fails(c=>c.args.sourceClaims.delete(c.claim.start));
    fails(c=>c.args.sourceClaims.set(c.claim.start,"unknown"));
    fails(c=>c.args.ledger=buildLedger(c.rom,{claims:[c.claim],
        protectedSpans:[{start:c.claim.start+0x02000000,bytes:1}]}));
    fails(c=>c.args.ledger=buildLedger(c.rom,{claims:[c.claim,{id:"contender",owner:"other role",
        type:"immutable-descriptor",start:c.claim.start,bytes:4,cells:[c.claim.cells[0]]}]}));
    fails(c=>c.w(c.claim.start-B,c.claim.cells[0].value^4)); // forged original digest
    // Targets landing in the corridor, in literal data or at an unaligned address.
    for(const target of [c=>c.end-4,c=>c.claim.start-B,c=>spec.targets[0]+1])fails(c=>{
        const value=u(target(c)-c.end-8);c.claim.cells[0].value=value;
        c.w(c.claim.start-B,value);c.args.ledger=buildLedger(c.rom,{claims:[c.claim]});
    });
}
console.log(`ARM relative table: ${passed} original-byte relocated complete proofs (local and automatically rooted), ${refused} refusals`);

if(process.argv.includes("--jvm")){
    // Only the private harness copy reserves these blocks. Neither the
    // diagnostic nor the production compiler admits them.
    const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
        {execFileSync}=require("node:child_process");
    const root=process.env.GBA_ARM_RELATIVE_ROOT||path.resolve(__dirname,"../..");
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"arm-rooted-table-jvm-"));
    const files=d=>fs.readdirSync(d).filter(p=>p.endsWith(".java")).map(p=>path.join(d,p));
    function run(exe,args,env=process.env){
        try{return execFileSync(exe,args,{cwd:root,encoding:"utf8",maxBuffer:10*1024*1024,stdio:"pipe",env});}
        catch(e){throw Error((e.stdout||"")+(e.stderr||"")||e.message);}
    }
    try{
        const tools=path.join(tmp,"tools");fs.mkdirSync(tools);
        const orig=path.join(root,"tools/recompiler.js"),recompiler=path.join(tools,"recompiler.js");
        for(const n of fs.readdirSync(path.join(root,"tools")))if(n!=="recompiler.js")
            fs.symlinkSync(path.join(root,"tools",n),path.join(tools,n));
        const src=fs.readFileSync(orig,"utf8"),needle='  drain(top,undefined,"entry-and-proven-roots");';
        assert.equal(src.split(needle).length,2);
        fs.writeFileSync(recompiler,src.replace(needle,needle+
            '\n  drain(JSON.parse(process.env.GBA_TEST_ARM_ROOTS).map(addr=>({addr,thumb:false})),undefined,"test-arm-table-closure");'));
        let runs=0;
        for(const [i,s] of layouts.entries()){
            const a=fixture(s),p=findRooted(a.rom,a.args),entryCount=p.entries.length,
                dir=path.join(tmp,String(i)),cart=path.join(dir,"input.gba"),gen=path.join(dir,"gen"),
                classes=path.join(dir,"classes"),probe=path.join(dir,"Probe.java");
            fs.mkdirSync(classes,{recursive:true});fs.writeFileSync(cart,a.rom);
            run(process.execPath,[recompiler,cart,"128","--profile",path.join(root,"tools/profile-empty.json"),
                "--java-dir",gen,"--no-cartridge"],{...process.env,GBA_TEST_ARM_ROOTS:JSON.stringify(p.targets)});
            fs.unlinkSync(cart);
            fs.writeFileSync(probe,`
package com.gba2apk.game;
final class Probe {
    static void eq(int got,int expected,String name) {
        if(got!=expected)throw new AssertionError(name+": "+Integer.toHexString(got));
    }
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached policy");
        final int[] targets={${p.targets}},offsets={${p.entries.map(x=>x.offset)}};
        final int n=targets.length;
        for (int ix=-1;ix<=n;ix++) {
            Game g=new Game(new byte[0]);
            final int expected=(ix<0||ix>=n) ? ${p.fallback} : targets[ix];
            final int[] seen={0,0},fallbackCount={0};
            g.R[${s.index}]=ix;
            g.ww(${p.table+4*entryCount},0x3293dca7);
            g.blockObserver=k->{
                if(k==expected){seen[0]++;seen[1]=g.CPSR;}
                if(k==${p.fallback})fallbackCount[0]++;
                if(k!=expected)for(int t:targets)if(k==t)throw new AssertionError("other target");
            };
            boolean bounded=false;
            final int terminal=expected==${p.fallback}?expected:expected+4;
            try {g.stepLogicFrame(128);}
            catch(IllegalStateException e){
                if(!e.getMessage().startsWith("límite de bloques por cuadro PC="+Integer.toHexString(terminal)+" modo=ARM"))throw e;
                bounded=true;
            }
            if(!bounded||seen[0]==0)throw new AssertionError("expected terminal loop");
            if(expected==${p.fallback}){
                if(fallbackCount[0]==0)throw new AssertionError("guard fallback");
                eq(g.R[7],0,"no target marker");
            }else{
                eq(seen[0],1,"exact selected entry");
                eq(fallbackCount[0],0,"guard not taken");
                eq(g.R[7],0x40+ix,"selected marker");
                eq(g.R[${s.out}],offsets[ix],"actual indexed offset");
            }
            eq(seen[1]&0x3f,0x1f,"mode at selected entry");
            for(int k=0;k<n;k++)eq(g.rw(${p.table}+4*k),offsets[k],"guest initializer");
            eq(g.rw(${p.table+4*entryCount}),0x3293dca7,"table guard");
        }
    }
}`);
            const bin=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
            run(bin,["-Xmx240m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
                "-source","8","-target","8","-d",classes,...files(gen),
                ...files(path.join(root,"java/src/com/gba2apk/game")),probe]);
            run(bin,["-Xmx96m","-cp",classes,"com.gba2apk.game.Probe"]);
            runs+=entryCount+2;
        }
        console.log("ARM rooted relative table: "+runs+" detached JVM executions with privately reserved case blocks");
    }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}

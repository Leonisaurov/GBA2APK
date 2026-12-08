"use strict";
const assert=require("node:assert/strict"),{createHash}=require("node:crypto");
const fs=require("node:fs"),path=require("node:path"),os=require("node:os"),{execFileSync}=require("node:child_process");
const {stage}=require("../wram-fragmented-java-blocks"),emit=require("../java_backend");
const {inspect}=require("../arm-rooted-fragment-install"),{layouts,fixture}=require("./fragmented-wram-live");
const B=0x08000000;
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const run=(x,args)=>execFileSync(x,args,{encoding:"utf8",maxBuffer:4*1024*1024,stdio:"pipe"});
let positives=0, declined=0;
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"fragmented-java-blocks-"));
try{
    for(const s of layouts)for(const delta of [0,s.mirror]){
        const {rom,labels}=fixture(s,"complete"), start=s.ram+delta, outer=B+labels.returned;
        const ldr=labels.join+4, lit=ldr+8+(rom.readUInt32LE(ldr)&0xfff);
        assert.equal(rom.readUInt32LE(lit),s.ram|1);
        rom.writeUInt32LE(start|1,lit);
        const owner=(id,source,bytes)=>({id,source,bytes,provenance:"attested-immutable-rom-owner"});
        const plan=inspect(rom,{romSha256:createHash("sha256").update(rom).digest("hex"),
            destination:s.ram,bytes:12,thumbBl:[{address:s.ram,target:(s.ram+8)|1}],
            owners:[owner("lo",B+s.prefix,2),owner("hi",B+s.suffix,10)]});
        assert.equal(plan.status,"composed-image-at-attested-launch",JSON.stringify(plan));
        const heads=[0,4,6,8,10].map(n=>({address:start+n,isa:"Thumb",width:n?2:4,
            origins:Array.from({length:n?2:4},(_,i)=>{
                const o=n+i, p=o<2;
                return {owner:p?"lo":"hi",source:B+(p?s.prefix+o:s.suffix+o-2),
                    writer:s.ram+(p?0:2),writerBytes:p?2:10};
            }),...(n?{}:{target:(start+8)|1,link:(start+4)|1})}));
        const original=[Object.freeze({key:outer,ninstr:1,lines:Object.freeze([`R[15] = ${outer}u; return;`]),succs:Object.freeze([])})];
        const result=stage(rom,plan,heads,original);
        assert.equal(result.status,"candidate-fragmented-java-blocks",JSON.stringify(result));
        assert.equal(result.admission,false);assert.equal(result.blocks[0],original[0]);assert.equal(original.length,1);
        assert.deepEqual(result.additions.map(b=>b.key),[0,4,6,8,10].map(n=>(start+n)|1));
        for(const b of result.additions){
            assert.match(b.lines[0],/^g.requireFragmentedThumbCode\(/);assert.equal(b.ninstr,1);
        }
        assert.match(result.additions[0].lines[0],/, 4\);$/);
        assert.equal(result.additions[0].succs[0].addr,start+8);
        assert.deepEqual(result.additions.at(-1).succs,[{addr:start+4,thumb:true}]);
        assert.deepEqual(result.additions[2].succs,[{addr:outer,thumb:false}]);
        const out=fs.mkdtempSync(path.join(tmp,"source-")),classes=path.join(out,"classes");
        emit(out,rom,outer,result.blocks,true,false);
        const backend=fs.readFileSync(path.join(out,"JavaBlock0.java"),"utf8");
        assert(backend.indexOf("g.requireFragmentedThumbCode")<backend.indexOf("R[14] ="));
        assert(!backend.includes("0xf802"));
        fs.writeFileSync(path.join(out,"Game.java"),`
package com.gba2apk.game;
final class Game {
    static final int CPSR_T=32;
    final int[] R=new int[16];
    int CPSR=0x3f,calls; boolean allowed;
    void requireFragmentedThumbCode(String id,int addr,int n){
        if(!allowed||!id.equals("${result.imageId}")||addr!=R[15]||(CPSR&32)==0||
            n!=(addr==${start}?4:2))throw new IllegalStateException("guard");
        calls++;
    }
    void unsupported(String why){throw new IllegalStateException(why);}
    boolean endBlock(){return true;}
    int imm(int v,int sh){if(sh!=0)throw new AssertionError();return v;}
    void alu(int op,int rn,int rd,int v,boolean set,boolean exc,boolean reg){
        if(op!=13||!set||exc||reg)throw new AssertionError();R[rd]=v;
        CPSR=(CPSR&0x3fffffff)|(v&0x80000000)|(v==0?0x40000000:0);
    }
    static void eq(int a,int b){if(a!=b)throw new AssertionError(a+" != "+b);}
    static void denied(Game g,int key,String part){
        try{Program.run(g,key);}catch(IllegalStateException e){if(e.getMessage().contains(part))return;throw e;}
        throw new AssertionError("unexpected admission");
    }
    public static void main(String[] args){
        Game g=new Game();g.R[15]=${start};g.R[14]=55;g.R[6]=${outer};
        denied(g,${start|1},"guard");eq(g.R[14],55);eq(g.R[15],${start});
        g.allowed=true;
        for(int i=0;i<5;i++)eq(Program.run(g,g.R[15]|1),1);
        eq(g.R[4],0x49);eq(g.R[5],0x5d);eq(g.R[14],${(start+4)|1});
        eq(g.R[15],${outer});eq(g.CPSR&32,0);eq(g.calls,5);
        g.R[15]=${start+10};g.R[14]=${(start+8)|1};g.CPSR|=32;
        denied(g,${(start+10)|1},"retorno");eq(g.R[15],${start+10});
        g.R[15]=${start+6};g.R[6]=${outer+4};
        denied(g,${(start+6)|1},"retorno");eq(g.R[15],${start+6});eq(g.CPSR&32,32);
    }
}
`);
        run(java,["-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8","-d",classes,
            ...fs.readdirSync(out).filter(f=>f.endsWith(".java")).map(f=>path.join(out,f))]);
        run(java,["-cp",classes,"com.gba2apk.game.Game"]); positives++;
        function deny(fn,reason){
            const q=structuredClone(plan),h=structuredClone(heads),b=[...original],r=Buffer.from(rom);
            fn(q,h,b,r);
            const out=stage(r,q,h,b);
            assert.equal(out.status,"indeterminate",JSON.stringify(out));
            assert.equal(out.reason,reason);assert.equal(out.admission,false);assert.equal(out.blocks,b);declined++;
        }
        deny((q,h,b)=>b.pop(),"outer-return");
        deny((q,h,b)=>b.push({key:outer,ninstr:1}),"stock-inventory");
        deny((q,h,b)=>b.push({key:(s.ram+s.mirror)|1,ninstr:1}),"physical-dispatch-conflict");
        deny((q,h,b)=>b.push({key:((s.ram-2)+s.mirror)|1,ninstr:1}),"physical-dispatch-conflict");
        deny((q,h,b)=>b[0]={...b[0],aliasOf:B+0xc0},"outer-not-emitted");
        deny((q,h,b,r)=>r.writeUInt32LE(0xeaffffff,outer-B),"outer-return");
        deny((q,h,b,r)=>r.writeUInt32LE(s.ram+2|1,lit),"outer-launch");
        deny((q,h,b,r)=>r.writeUInt32LE(0xe12fff16,q.launchSite-B),"outer-launch");
        deny((q,h,b,r)=>r.writeUInt16LE(0x4738,h.find(x=>x.address===start+6).origins[0].source-B),"unsupported-thumb-route");
        deny((q,h,b,r)=>r.writeUInt16LE(0x4770,h.find(x=>x.address===start+6).origins[0].source-B),"open-or-cyclic-thumb-route");
        deny((q,h)=>h.splice(h.findIndex(x=>x.address===start+8),1),"missing-entry");
        deny((q,h)=>h.splice(h.findIndex(x=>x.address===start+10),1),"open-or-cyclic-thumb-route");
    }
    console.log("WRAM Java blocks: "+positives+" emitted/JVM-stub candidates, "+declined+" unchanged refusals; no Game integration");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}

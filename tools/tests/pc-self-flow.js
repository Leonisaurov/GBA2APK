"use strict";
// Ordinary, relocated ARM/Thumb PC reads with no cartridge at runtime.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-pc-self-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
const srcs=dir=>fs.readdirSync(dir).filter(n=>n.endsWith(".java")).map(n=>path.join(dir,n));
const run=(ex,a)=>execFileSync(ex,a,{timeout:90000,maxBuffer:4<<20,encoding:"utf8"});
const base=0x08000000;
const armBranch=(from,to)=>0xea000000|(((to-from-8)>>2)&0xffffff);
try{
    for(const phase of [0,1])for(const mode of ["arm","thumb"]){
        const thumb=mode==="thumb",dir=path.join(tmp,mode+phase);
        fs.mkdirSync(dir);
        const rom=Buffer.alloc(0x400,0xff);
        const start=0xc0+phase*0x48,entry=thumb?start+0x30+phase*2:start,step=thumb?2:4;
        const fallback=entry+0x18,target=entry+2*step;
        const word=(p,v)=>rom.writeUInt32LE(v>>>0,p),half=(p,v)=>rom.writeUInt16LE(v,p);
        word(0,armBranch(0,start));rom[0xb2]=0x96;
        if(thumb){
            word(start,0xe59f1000);word(start+4,0xe12fff11);word(start+8,base+entry+1);
            half(entry,0x46ff);     // MOV pc,pc: keeps original halfword phase and Thumb
            half(entry+2,0x23eb);   // poison: MOVS r3,#0xeb
            half(target,0x2353);half(target+2,0x4687); // MOVS r3,#0x53; MOV pc,r0
        }else{
            word(entry,phase?0x11a0f00f:0xe1a0f00f); // MOVNE/MOV pc,pc
            word(entry+4,phase?armBranch(entry+4,fallback):0xe3a030eb);
            word(target,0xe3a03053);word(target+4,0xe1a0f000); // MOV r3,#0x53; MOV pc,r0
            if(phase){word(fallback,0xe3a03028);word(fallback+4,0xe1a0f000);}
        }
        const cart=path.join(dir,"fixture.gba");fs.writeFileSync(cart,rom);
        function build(budget,gen){
            const audit=gen+".json";
            run(process.execPath,[path.join(root,"tools/recompiler.js"),cart,String(budget),"--java-dir",gen,
                "--no-cartridge","--profile",path.join(root,"tools/profile-empty.json"),"--audit",audit]);
            return JSON.parse(fs.readFileSync(audit,"utf8"));
        }
        const gen=path.join(dir,"generated"),key=base+entry+Number(thumb),targetKey=base+target+Number(thumb);
        const cap=build(thumb?2:1,path.join(dir,"cap"));
        assert(cap.coverage.missingRoutes.examples.some(e=>e.target===targetKey&&e.reason==="budget-truncated"&&e.kind==="pc-derived"),
            `${mode}/${phase}: precise cap report for the statically derived successor`);
        const full=build(32,gen);
        assert.equal(full.coverage.missingRoutes.byReason["budget-truncated"]??0,0);
        assert.equal(full.coverage.missingRoutes.routes,0);
        const mov=full.coverage.indirectTransfers.byFamily[thumb?"thumb.mov-pc-register":"arm.alu-pc"];
        assert.equal(mov?.emittedSites,phase&&!thumb?2:1,"only ordinary MOV pc,r0 remains dynamic");
        fs.unlinkSync(cart);
        const out=path.join(dir,"classes"),probe=path.join(dir,"PcSelfProbe.java");
        fs.mkdirSync(out);
        fs.writeFileSync(probe,`
package com.gba2apk.game;
final class PcSelfProbe {
    static final int KEY=${key}, TARGET=${targetKey}, FALLBACK=${base+fallback};
    static final boolean THUMB=${thumb}, PRED=${!!phase&&!thumb};
    static void eq(int a,int b,String what){
        if(a!=b)throw new AssertionError(what+": "+Integer.toHexString(a)+" != "+Integer.toHexString(b));
    }
    static void block(Game g,int k){
        if(Program.run(g,k)==0)throw new AssertionError("missing dispatch "+Integer.toHexString(k));
    }
    static void check(boolean zero){
        final int bad=0x02004000;
        Game g=new Game(new byte[0]);
        int state=0x1f|(THUMB?32:0)|(zero?0x40000000:0);
        g.CPSR=state;
        g.R[15]=KEY&~1;
        g.R[0]=bad;
        g.R[3]=0xa5;
        block(g,KEY);
        eq(g.R[3],0xa5,"poison and target not run in first block");
        int next=PRED&&zero?FALLBACK:TARGET;
        eq(g.R[15],next&~1,"architectural PC / predicate");
        eq(g.CPSR,state,"MOV pc must preserve mode and status");
        block(g,next);
        eq(g.R[3],PRED&&zero?0x28:0x53,"selected destination marker");
        eq(g.R[15],bad,"dynamic MOV pc,r0 still uses register");
        eq(g.CPSR&32,state&32,"dynamic MOV preserves mode");
        eq(Program.run(g,bad|((state>>>5)&1)),0,"unknown dynamic destination not admitted");
    }
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected detached code");
        check(false);
        if(PRED)check(true);
    }
}`);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",out,...srcs(gen),...srcs(path.join(root,"java/src/com/gba2apk/game")),probe]);
        run(java,["-Xmx150m","-cp",out,"com.gba2apk.game.PcSelfProbe"]);
    }
    console.log("PASS rooted PC-self flow: ARM AL/NE taken and bypass, both Thumb halfword phases, four cap routes and five detached JVM paths");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}

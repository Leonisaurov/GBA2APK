"use strict";
const assert=require("node:assert/strict"),{inspect}=require("../arm-closed-relative-table");
const B=0x08000000,u=x=>x>>>0;
const layouts=[
    {start:0x1c0,source:0x410,targets:[0x154,0x280],fallback:0x1a0,index:0,base:4,sc:1,out:5,ram:0x02000000,imm:0x402},
    {start:0x348,source:0x239,targets:[0x420,0x210,0x474],fallback:0x493,index:4,base:2,sc:10,out:6,ram:0x03000000,imm:0x403}
];
function armB(site,to,c){assert((to-site-8)%4===0);return u((c<<28)|0x0a000000|(((to-site-8)>>2)&0xffffff));}
function fixture(s){
    const rom=Buffer.alloc(0x620,0xff), data=(s.source+3)&~3,fallback=(s.fallback+3)&~3,
        n=s.targets.length, start=s.start, end=start+4*(2*n+4),
        w=(p,v)=>rom.writeUInt32LE(u(v),p);
    w(0,armB(0,start,14));rom[0xb2]=0x96;
    w(start,0xe3a00000|(s.base<<12)|s.imm);
    s.targets.forEach((to,i)=>{
        const at=start+4+8*i,literal=data+4*i,d=literal-at-8,value=u(to-end-8);
        assert(Math.abs(d)<0x1000);
        w(at,0xe51f0000|(s.sc<<12)|(d>=0?1<<23:0)|Math.abs(d));
        w(at+4,0xe5800000|(s.base<<16)|(s.sc<<12)|4*i);
        w(literal,value);w(to,0xe3a07040+i);w(to+4,0xeafffffe);
    });
    w(end-12,0xe3500000|(s.index<<16)|(n-1));
    w(end-8,armB(end-8,fallback,8));w(fallback,0xeafffffe);
    w(end-4,0xe7900100|(s.base<<16)|(s.out<<12)|s.index);
    w(end,0xe08ff000|s.out);
    return {rom};
}
{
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
        const src=fs.readFileSync(orig,"utf8"),needle='  require("./java_backend")(javaDir, rom, entryTarget, blocks, noCartridge, cartFetchTiming,';
        assert.equal(src.split(needle).length,2);
        fs.writeFileSync(recompiler,src.replace(needle,`
  if(process.env.GBA_TEST_CLOSED_ARM_TABLE){
    const {plan}=require("./arm-relative-table-java-descriptor");
    const staged=plan(rom,blocks,maxBlocks);
    if(staged.status!=="candidate-closed-arm-table")throw Error(staged.reason);
    const again=plan(Buffer.from(rom),blocks,maxBlocks);
    if(again.registration.source!==staged.registration.source||
       again.registration.sha256!==staged.registration.sha256)throw Error("determinism");
    const denial=plan(rom,blocks,blocks.length);
    if(denial.reason!=="budget"||denial.registration)throw Error("cap emitted descriptor");
    fs.mkdirSync(javaDir,{recursive:true});
    fs.writeFileSync(require("node:path").join(javaDir,staged.registration.file),staged.registration.source,{flag:"wx"});
    blocks.splice(0,blocks.length,...staged.blocks);
  }
`+needle));
        let runs=0;
        for(const [i,s] of layouts.entries()){
            const a=fixture(s),p=inspect(a.rom),entryCount=p.entries.length,
                dir=path.join(tmp,String(i)),cart=path.join(dir,"input.gba"),gen=path.join(dir,"gen"),
                classes=path.join(dir,"classes"),probe=path.join(dir,"Probe.java");
            fs.mkdirSync(classes,{recursive:true});fs.writeFileSync(cart,a.rom);
            run(process.execPath,[recompiler,cart,"128","--profile",path.join(root,"tools/profile-empty.json"),
                "--java-dir",gen,"--no-cartridge"],{...process.env,GBA_TEST_CLOSED_ARM_TABLE:"1"});
            const baseline=path.join(dir,"baseline");
            run(process.execPath,[recompiler,cart,"128","--profile",path.join(root,"tools/profile-empty.json"),
                "--java-dir",baseline,"--no-cartridge"]);
            const descriptor=path.join(gen,"ArmRelativeTableRegistration.java");
            const source=fs.readFileSync(descriptor,"utf8");
            assert(!source.includes("gba_dp")&&!source.includes("Program.run"));
            fs.unlinkSync(descriptor);
            const r=require("../check-additive-java-retention").compareAdditiveJavaRetention(baseline,gen);
            assert(r.additive,JSON.stringify(r));
            assert(p.targets.every(k=>r.added.includes("0x"+k.toString(16).padStart(8,"0"))));
            fs.writeFileSync(descriptor,source);
            fs.unlinkSync(cart);
            fs.writeFileSync(probe,`
package com.gba2apk.game;
final class Probe {
    static void eq(int got,int expected,String name) {
        if(got!=expected)throw new AssertionError(name+": "+Integer.toHexString(got));
    }
    public static void main(String[] args) {
        if(!ArmRelativeTableRegistration.ROM_SHA256.equals(Program.ROM_SHA256))throw new AssertionError("ROM binding");
        eq(ArmRelativeTableRegistration.CORRIDOR_KEY,${p.begin},"origin");
        eq(ArmRelativeTableRegistration.TABLE_BYTES,${p.bytes},"table width");
        eq(ArmRelativeTableRegistration.TABLE_ADDRESS,${p.table},"table address");
        eq(ArmRelativeTableRegistration.INDEX_REGISTER,${s.index},"selector register");
        eq(ArmRelativeTableRegistration.RESULT_REGISTER,${s.out},"result register");
        eq(ArmRelativeTableRegistration.cellCount(),${entryCount},"table cells");
        eq(ArmRelativeTableRegistration.privilegedCount(),${entryCount*2},"privileged heads");
        eq(ArmRelativeTableRegistration.transitionCount(),${entryCount*3+2},"edge rows");
        final int[] cellTargets={${p.targets}},cellOffsets={${p.entries.map(x=>x.offset)}};
        for(int slot=0;slot<cellTargets.length;slot++){
            ArmRelativeTableRegistration.Cell c=ArmRelativeTableRegistration.cellAt(slot);
            eq(c.slot,slot,"slot");
            eq(c.nextKey,cellTargets[slot],"cell destination");
            eq(c.offset,cellOffsets[slot],"signed relative offset");
            eq(c.address,${p.table}+slot*4,"cell physical address");
            eq(c.bank,${p.table>>>24},"cell bank");
            eq(c.physicalOffset,slot*4,"physical cell offset");
        }
        for(int i=0;i<ArmRelativeTableRegistration.transitionCount();i++){
            ArmRelativeTableRegistration.Transition e=ArmRelativeTableRegistration.transitionAt(i);
            eq(e.instructionAt(0),e.sourceKey,"prefix head");
            eq(e.instructionAt(e.instructionCount()-1),e.instruction,"prefix terminal");
            if(e.kind==ArmRelativeTableRegistration.CASE)
                eq(e.nextKey,ArmRelativeTableRegistration.cellAt(e.slot).nextKey,"bound case");
            if(e.kind==ArmRelativeTableRegistration.GUARD)
                eq(e.instruction,ArmRelativeTableRegistration.GUARD_PC,"guard prefix terminal");
        }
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
        console.log("ARM closed relative-table Java descriptor: "+runs+" detached JVM executions with exact additive retention");
    }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}

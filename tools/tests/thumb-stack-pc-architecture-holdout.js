"use strict";
// Attach a resolved equivalent by adding an encoded but never taken BNE.
// Both versions execute the original stack-mediated POP PC, not that edge.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=process.env.GBA_STACK_PC_ARCH_ROOT||path.resolve(__dirname,"../..");
const expectResolved=process.argv.includes("--expect-resolved");
const BASE=0x08000000;
const layouts=[
    {entry:0x182,target:0x250,r:3,sp:0x03007b00,odd:false},
    {entry:0x264,target:0x334,r:5,sp:0x02005800,odd:true}
];
function fixture(layout,multi,anchored){
    const {entry,target,r,odd}=layout,rom=Buffer.alloc(0x640,0xff);
    const h=(at,v)=>rom.writeUInt16LE(v,at),w=(at,v)=>rom.writeUInt32LE(v>>>0,at);
    let at=entry; const emit=v=>{h(at,v);at+=2;};
    w(0,0xea00002e);rom[0xb2]=0x96;
    w(0xc0,0xe59f6000);w(0xc4,0xe12fff16);w(0xc8,BASE+entry+1);
    const imm=(target-((entry+4)&~3))/4;
    assert(Number.isInteger(imm)&&imm>=0&&imm<256);
    emit(0xa000|(r<<8)|imm);if(odd)emit(0x3000|(r<<8)|1);
    emit(0x4280); // CMP r0,r0: Z=1 independent of guest data.
    const off=(target-at-4)/2;assert(off>=0&&off<128);
    emit(anchored?0xd100|off:0x46c0);
    emit(0xb400|(1<<r)|(multi?3:0));
    if(multi){emit(0x2011);emit(0x2122);emit(0x4280);}
    emit(0xbd00|(multi?3:0));
    h(target,0x275b);h(target+2,0xdf03);h(target+4,0xe7fe);
    for(let i=0;i+4<=rom.length;i++){
        const v=rom.readUInt32LE(i);
        assert.notEqual(v,BASE+target,"unexpected stored even pointer");
        assert.notEqual(v,BASE+target+1,"unexpected stored tagged pointer");
    }
    return rom;
}
const sources=p=>fs.readdirSync(p).filter(x=>x.endsWith(".java")).map(x=>path.join(p,x));
function run(exe,args){
    try{return execFileSync(exe,args,{cwd:root,encoding:"utf8",maxBuffer:10*1024*1024,stdio:"pipe"});}
    catch(e){throw Error((e.stdout||"")+(e.stderr||"")||e.message);}
}
function verify(s,multi,anchored,temp){
    const rom=fixture(s,multi,anchored),key=(BASE+s.target)|1,missing=!anchored&&!expectResolved,
        dir=fs.mkdtempSync(path.join(temp,"case-")),input=path.join(dir,"fixture.gba"),
        output=path.join(dir,"out"),classes=path.join(dir,"classes"),probe=path.join(dir,"Probe.java");
    fs.writeFileSync(input,rom);fs.mkdirSync(classes);
    run(process.execPath,["tools/recompiler.js",input,"64","--profile","tools/profile-empty.json",
        "--java-dir",output,"--no-cartridge"]);
    fs.unlinkSync(input);
    const java=sources(output),blocks=java.filter(x=>/^JavaBlock.*\.java$/.test(path.basename(x)))
        .map(x=>fs.readFileSync(x,"utf8")).join("\n");
    const dispatch=k=>blocks.includes("case 0x"+k.toString(16)+":");
    assert.equal(dispatch(key),!missing,"stack target dispatch");
    assert(!dispatch(key^1),"POP PC does not exchange to ARM");
    fs.writeFileSync(probe,`
package com.gba2apk.game;
final class Probe {
    static void eq(int got,int expected,String label) {
        if(got!=expected)throw new AssertionError(label+": "+Integer.toHexString(got));
    }
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached policy");
        Game g=new Game(new byte[0]);
        int sp=${s.sp};
        g.R[13]=sp;g.R[0]=0x12345678;g.R[1]=0x87654321;
        g.ww(sp,0xd2348a9f);g.ww(sp-${multi?16:8},0x291ae451);
        final int[] seen={0,0};
        g.blockObserver=k->{if(k==${key}){seen[0]++;seen[1]=g.CPSR;}};
        boolean refused=false;
        try {g.stepLogicFrame(128);}
        catch(IllegalStateException e){
            if(!${missing}||!e.getMessage().startsWith("bloque sin traducir PC=${(BASE+s.target).toString(16)} modo=Thumb"))throw e;
            eq(g.R[15],${BASE+s.target},"exact missing PC"); refused=true;
        }
        if(refused!=${missing})throw new AssertionError("unexpected refusal");
        eq(seen[0],1,"exact dispatch attempts");eq(seen[1],0x6000003f,"CPSR at dispatch");
        eq(g.R[7],refused?0:0x5b,"target marker");eq(g.R[13],sp,"SP restored");
        eq(g.R[0],0x12345678,"r0 restored");eq(g.R[1],0x87654321,"r1 restored");
        eq(g.rw(sp-4),${BASE+s.target+Number(s.odd)},"stack PC bits preserved");
        if(${multi}){
            eq(g.rw(sp-12),0x12345678,"lowest stack cell");
            eq(g.rw(sp-8),0x87654321,"next stack cell");
        }
        eq(g.rw(sp),0xd2348a9f,"upper guard");
        eq(g.rw(sp-${multi?16:8}),0x291ae451,"lower guard");
    }
}`);
    const bin=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
    run(bin,["-Xmx240m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...java,...sources(path.join(root,"java/src/com/gba2apk/game")),probe]);
    run(bin,["-Xmx96m","-cp",classes,"com.gba2apk.game.Probe"]);
}
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"thumb-pop-pc-arch-"));
try{
    for(const s of layouts)for(const multi of [false,true])for(const anchored of [true,false])
        verify(s,multi,anchored,temp);
    console.log(expectResolved?"Thumb stack PC: 8 exact detached JVM paths":
        "Thumb stack PC: four anchored detached paths pass and four computed targets are absent");
}finally{fs.rmSync(temp,{recursive:true,force:true});}

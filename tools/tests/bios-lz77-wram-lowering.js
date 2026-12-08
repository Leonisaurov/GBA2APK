"use strict";
// Same aligned eight-byte LZ packet, ARM and Thumb SWI11, at the last
// admitted bytes of disjoint RAM banks. ROM uses emitted static lowering;
// a RAM source must use the ordinary BIOS runtime, with no hidden ROM.
// R0/R1 are source-derived from mGBA HLE, not a hardware or fresh emulator claim:
// https://github.com/mgba-emu/mgba/blob/3a5e34be33dc7f8f707e5bc9db69e8a430046f21/src/gba/bios.c#L612-L697
// R3 is deliberately not asserted: the two project paths differ today.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=process.env.GBA_LZ11_STATIC_ROOT||path.resolve(__dirname,"../..");
const expectDynamic=process.argv.includes("--expect-dynamic-r0-r1");
const {inspect}=require(path.join(root,"tools/bios-visual-lowering.js"));
const ROM=0x08000000, PACKET=[0x10,5,0,0,0x40,0xad,0x10,0];
const venues=[
    {thumb:false,entry:0x178,pool:0x1a8,resource:0x290,ram:0x0203fff8,limit:0x03007f00},
    {thumb:true,entry:0x242,pool:0x278,resource:0x310,ram:0x03007ef8,limit:0x02040000}
];
function fixture(v,inRom,overflow){
    const rom=Buffer.alloc(0x580,0xff),{entry,pool,resource,thumb,ram,limit}=v,
        src=inRom?ROM+resource:ram,dst=limit-(overflow?4:5);
    const w=(a,x)=>rom.writeUInt32LE(x>>>0,a),h=(a,x)=>rom.writeUInt16LE(x,a);
    const br=(a,to)=>w(a,0xea000000|(((to-a-8)>>2)&0xffffff));
    rom[0xb2]=0x96;
    w(pool,src);w(pool+4,dst);
    if(inRom)rom.set(PACKET,resource);
    let swi;
    if(thumb){
        br(0,0xc0);w(0xc0,0xe59f5000);w(0xc4,0xe12fff15);w(0xc8,ROM+entry+1);
        const load=(a,r,slot)=>h(a,0x4800|(r<<8)|((slot-((a+4)&~3))>>>2));
        h(entry,0x2255);load(entry+2,0,pool);load(entry+4,1,pool+4);swi=entry+6;
        h(swi,0xdf11);h(swi+2,0x275b);h(swi+4,0xdf03);h(swi+6,0xe7fe);
    }else{
        br(0,entry);
        const load=(a,r,slot)=>w(a,0xe59f0000|(r<<12)|(slot-a-8));
        w(entry,0xe3a02055);load(entry+4,0,pool);load(entry+8,1,pool+4);swi=entry+12;
        w(swi,0xef110000);w(swi+4,0xe3a0705b);w(swi+8,0xef030000);w(swi+12,0xeafffffe);
    }
    return {rom,src,dst,swi};
}
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
function run(exe,args){
    const r=spawnSync(exe,args,{cwd:root,encoding:"utf8",maxBuffer:4*1024*1024});
    if(r.error)throw r.error;
    assert.equal(r.status,0,r.stdout+r.stderr);
}
function test(v,inRom,overflow,tmp){
    const {rom,src,dst,swi}=fixture(v,inRom,overflow), needsPlan=inRom&&!overflow,
        advances=needsPlan||(!inRom&&expectDynamic&&!overflow), n=PACKET.length;
    const plan=inspect(rom,swi,v.thumb);
    assert.equal(!!plan,needsPlan,"precise static admission");
    if(plan){
        assert.equal(plan.source,src);assert.equal(plan.sourceEnd,src+n);
        assert.equal(plan.dest,dst);assert.equal(plan.destEnd,dst+5);
        assert.deepEqual(plan.data,Array(5).fill(0xad));
    }
    const dir=fs.mkdtempSync(path.join(tmp,"case-")),cart=path.join(dir,"input.gba"),gen=path.join(dir,"gen"),
        cls=path.join(dir,"classes"),probe=path.join(dir,"Lz11StaticProbe.java");
    fs.mkdirSync(cls);fs.writeFileSync(cart,rom);
    run(process.execPath,["tools/recompiler.js",cart,"96","--profile","tools/profile-empty.json",
        "--java-dir",gen,"--no-cartridge","--bios-visual"]);
    fs.unlinkSync(cart);
    assert.equal(fs.existsSync(path.join(gen,"NativeBiosVisual.java")),needsPlan,"actual emitted static helper");
    fs.writeFileSync(probe,`
package com.gba2apk.game;
final class Lz11StaticProbe {
    static void eq(int got,int want,String label){
        if(got!=want)throw new AssertionError(label+": "+Integer.toHexString(got)+" != "+Integer.toHexString(want));
    }
    public static void main(String[] unused) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("ROM present");
        Game g=new Game(new byte[0]); int src=${src},dst=${dst}; int[] packet={${PACKET.join(",")}};
        if(!${inRom})for(int i=0;i<packet.length;i++)g.wb(src+i,packet[i]);
        for(int i=-1;i<=5;i++)g.wb(dst+i,0x80+i);
        boolean rejected=false;
        try { g.stepLogicFrame(256); }
        catch(IllegalStateException e) {
            if(!${overflow}||!e.getMessage().startsWith(${inRom?'"lectura de cartucho no traducida"':'"destino de compresión BIOS fuera de búfer"'}))throw e;
            rejected=true;
        }
        eq(rejected?1:0,${overflow?1:0},"bounds refusal");
        for(int i=-1;i<=5;i++)eq(g.rb(dst+i),!rejected&&i>=0&&i<5?0xad:0x80+i,"write/guard "+i);
        if(!${inRom})for(int i=0;i<packet.length;i++)eq(g.rb(src+i),packet[i],"preserve source "+i);
        eq(g.R[0],src+${advances?n:0},"consumed source");
        eq(g.R[1],dst+${advances?5:0},"logical end");
        eq(g.R[2],0x55,"unrelated R2");
        eq(g.R[7],rejected?0:0x5b,"continuation");
        eq(g.CPSR&32,${v.thumb?32:0},"ISA mode");
    }
}`);
    run(java,["-Xmx256m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",cls,...sources(gen),
        ...sources(path.join(root,"java/src/com/gba2apk/game")),probe]);
    run(java,["-Xmx96m","-cp",cls,"com.gba2apk.game.Lz11StaticProbe"]);
}
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-lz11-static-"));
try{
    for(const v of venues)for(const inRom of [true,false])for(const overflow of [false,true])test(v,inRom,overflow,temp);
    console.log("SWI11 lowering: 2 static R0/R1 advancements, 2 disjoint RAM calls with "+(expectDynamic?"advancement":"observed stock unchanged R0/R1")+
        ", 4 atomic bank-limit refusals across ARM/Thumb");
}finally{fs.rmSync(temp,{recursive:true,force:true});}

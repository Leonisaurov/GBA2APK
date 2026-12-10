"use strict";
// Original bytes: synthesize register targets with ADR/ADDS, never a ROM
// pointer. MOV PC preserves Thumb; BX derives state from bit zero.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=process.env.GBA_INDIRECT_ARCH_ROOT||path.resolve(__dirname,"../..");
const acceptHigh=process.argv.includes("--expect-high-registers");
const compilerOption=process.env.GBA_INDIRECT_ARCH_FLAG;
const flags=acceptHigh&&compilerOption?[compilerOption]:[];
const B=0x08000000;
const layouts=[
    {entry:0x182,target:0x258,low:3,high:9},
    {entry:0x214,target:0x2fc,low:5,high:12}
];
const transfers=[
    {label:"MOV-PC even stays Thumb",bx:false,odd:false,thumb:true},
    {label:"BX odd enters Thumb",bx:true,odd:true,thumb:true},
    {label:"BX even enters ARM",bx:true,odd:false,thumb:false}
];

function fixture(s,t,kind){
    const {entry,target,low,high}=s,roundTrip=kind==="round-trip",
        site=entry+(t.odd?6:4)+(roundTrip?2:0);
    const throughHigh=kind!=="low",unknown=kind==="unknown";
    const rom=Buffer.alloc(0x600,0xff),h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v>>>0,p);
    const mov=(dst,src)=>0x4600|((dst&8)<<4)|(src<<3)|(dst&7);
    w(0,0xea00002e);rom[0xb2]=0x96;
    w(0xc0,0xe59f6000);w(0xc4,0xe12fff16);w(0xc8,B+entry+1);
    const adr=(target-((entry+4)&~3))/4;
    assert(Number.isInteger(adr)&&adr>=0&&adr<=0xff);
    h(entry,0xa000|(low<<8)|adr);
    if(t.odd)h(entry+2,0x3000|(low<<8)|1);
    // The negative producer copies a live, unproved high register even
    // though the unrelated earlier ADR produces the same value at runtime.
    h(site-(roundTrip?4:2),throughHigh?mov(high,unknown?8:low):0x46c0);
    if(roundTrip)h(site-2,mov(low,high));
    const operand=throughHigh&&!roundTrip?high:low;
    h(site,t.bx?(0x4700|(operand<<3)):mov(15,operand));
    if(t.thumb){
        h(target,0x2745);h(target+2,0xdf03);h(target+4,0xe7fe);
    }else{
        w(target,0xe3a07045);w(target+4,0xef030000);w(target+8,0xeafffffe);
    }
    const key=(B+target)|Number(t.thumb),value=B+target+Number(t.odd);
    for(let i=0;i+4<=rom.length;i++){
        const v=rom.readUInt32LE(i);
        assert.notEqual(v,B+target,"unexpected even ROM target pointer");
        assert.notEqual(v,B+target+1,"unexpected odd ROM target pointer");
    }
    return {rom,key,target,operand,value};
}
function run(exe,args){
    try{return execFileSync(exe,args,{cwd:root,encoding:"utf8",maxBuffer:10*1024*1024,stdio:"pipe"});}
    catch(e){throw Error((e.stdout||"")+(e.stderr||"")||e.message);}
}
const sources=p=>fs.readdirSync(p).filter(x=>x.endsWith(".java")).map(x=>path.join(p,x));
function verify(s,t,kind,temp){
    const unknown=kind==="unknown", f=fixture(s,t,kind),missing=unknown||(kind!=="low"&&!acceptHigh),
        dir=fs.mkdtempSync(path.join(temp,"case-")),input=path.join(dir,"fixture.gba"),
        output=path.join(dir,"out"),classes=path.join(dir,"classes"),probe=path.join(dir,"Probe.java");
    fs.writeFileSync(input,f.rom);fs.mkdirSync(classes);
    run(process.execPath,["tools/recompiler.js",input,"64","--profile","tools/profile-empty.json",
        "--java-dir",output,"--no-cartridge",...flags]);fs.unlinkSync(input);
    const java=sources(output),blocks=java.filter(x=>/^JavaBlock.*\.java$/.test(path.basename(x)))
        .map(x=>fs.readFileSync(x,"utf8")).join("\n");
    assert.equal(blocks.includes("case 0x"+f.key.toString(16)+":"),!missing,t.label+" target dispatch");
    assert(!blocks.includes("case 0x"+(f.key^1).toString(16)+":"),t.label+" wrong mode");
    fs.writeFileSync(probe,`
package com.gba2apk.game;
final class Probe {
    static void eq(int actual,int expected,String label) {
        if(actual!=expected)throw new AssertionError(label+": "+Integer.toHexString(actual));
    }
    public static void main(String[] a) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached policy");
        Game g=new Game(new byte[0]);
        if(${unknown})g.R[8]=${f.value};
        final int[] observed={0,0};
        g.blockObserver=k->{ if(k==${f.key}) { observed[0]++; observed[1]=g.CPSR; } };
        boolean refused=false;
        try { g.stepLogicFrame(128); }
        catch(IllegalStateException e){
            if(!${missing}||!e.getMessage().startsWith("bloque sin traducir PC=${(B+f.target).toString(16)} modo=${t.thumb?"Thumb":"ARM"}")) throw e;
            eq(g.R[15],${B+f.target},"PC at refusal");
            refused=true;
        }
        if(refused!=${missing})throw new AssertionError("unexpected stop status");
        eq(observed[0],1,"target dispatch attempts");
        eq(observed[1],${t.thumb?"0x3f":"0x1f"},"CPSR at target");
        eq(g.R[${f.operand}],${f.value},"transfer preserved source register");
        eq(g.R[7],refused?0:0x45,"target marker");
    }
}`);
    const javaBin=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
    run(javaBin,["-Xmx240m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...java,...sources(path.join(root,"java/src/com/gba2apk/game")),probe]);
    run(javaBin,["-Xmx96m","-cp",classes,"com.gba2apk.game.Probe"]);
}
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"thumb-indirect-arch-"));
try{
    for(const s of layouts)for(const t of transfers)for(const kind of ["low","high"])
        verify(s,t,kind,temp);
    verify(layouts[0],transfers[0],"round-trip",temp);
    verify(layouts[1],transfers[2],"round-trip",temp);
    verify(layouts[0],transfers[0],"unknown",temp);
    verify(layouts[1],transfers[2],"unknown",temp);
    console.log(acceptHigh?"Thumb indirect architecture: 14 detached JVM successes and two unknown-input refusals":
        "Thumb indirect architecture: six low-register controls pass; eight high-register and two unknown targets absent with exact PC and mode");
}finally{fs.rmSync(temp,{recursive:true,force:true});}

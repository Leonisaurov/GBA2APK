"use strict";
// A proved Thumb ADD-to-PC slice only adds a destination. The original
// transfer remains dynamic, including when a producer cannot be proved.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const stock=process.env.GBA_ADD_PC_STOCK_ROOT||path.resolve(__dirname,"../..");
const candidate=process.env.GBA_ADD_PC_CANDIDATE_ROOT||stock;
const B=0x08000000;
const layouts=[
    {entry:0x280,reg:3,delta:0x40,unknownDelta:0x65},
    {entry:0x326,reg:5,delta:0x45,unknownDelta:0x68}
];

function fixture({entry,reg,delta,unknownDelta},kind){
    const rom=Buffer.alloc(0x800,0xff),h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v>>>0,p);
    const unknown=kind==="unknown",site=entry+4,disp=unknown?unknownDelta:-delta;
    const target=(site+4+disp)&~1,decoy=(site+4+0x32)&~1;
    w(0,0xea00002e);rom[0xb2]=0x96;
    w(0xc0,0xe59f6000);w(0xc4,0xe12fff16);w(0xc8,B+entry+1);
    h(entry,0x2000|(reg<<8)|(unknown?0x32:0));
    // LDR via live WRAM base overwrites the prior, plausible constant.
    h(entry+2,unknown?(0x6800|reg):(0x3800|(reg<<8)|delta));
    h(site,kind==="direct"?(0xe000|(((target-site-4)>>1)&2047)):(0x4487|(reg<<3)));
    h(target,0x2745);h(target+2,0xdf03);h(target+4,0xe7fe);
    h(decoy,0x275a);h(decoy+2,0xdf03);h(decoy+4,0xe7fe);
    const key=(B+target)|1,decoyKey=(B+decoy)|1;
    for(let i=0;i+4<=rom.length;i++){
        const word=rom.readUInt32LE(i);
        for(const k of [key,decoyKey])assert.notEqual(word,k,"unexpected pointer");
    }
    return {rom,site,target,key,reg,disp,decoyKey,unknown};
}
const files=p=>fs.readdirSync(p).filter(n=>n.endsWith(".java")).sort().map(n=>path.join(p,n));
function run(root,exe,args){
    try{return execFileSync(exe,args,{cwd:root,encoding:"utf8",maxBuffer:8*1024*1024,stdio:"pipe"});}
    catch(e){throw Error((e.stdout||"")+(e.stderr||"")||e.message);}
}
function verify(layout,kind,experimental,temp){
    const root=experimental?candidate:stock;
    const dir=fs.mkdtempSync(path.join(temp,"case-")),input=path.join(dir,"fixture.gba"),
        output=path.join(dir,"out"),classes=path.join(dir,"classes"),probe=path.join(dir,"Probe.java");
    const f=fixture(layout,kind),missing=f.unknown||(!experimental&&kind!=="direct");
    fs.writeFileSync(input,f.rom);fs.mkdirSync(classes);
    run(root,process.execPath,["tools/recompiler.js",input,"64","--profile","tools/profile-empty.json",
        "--java-dir",output,"--no-cartridge",...(experimental?["--prove-thumb-add-pc-slice"]:[])]);
    fs.unlinkSync(input);
    const java=files(output),byName=Object.fromEntries(java.map(p=>[path.basename(p),fs.readFileSync(p,"utf8")]));
    const all=Object.entries(byName).filter(([name])=>/^JavaBlock.*\.java$/.test(name)).map(([,src])=>src).join("\n");
    const dispatch=k=>"case 0x"+k.toString(16)+":";
    assert.equal(all.includes(dispatch(f.key)),!missing,kind+" target dispatch");
    assert(!all.includes(dispatch(f.decoyKey)),kind+" stale decoy was emitted");
    if(kind!=="direct"){
        assert(all.includes("R[15] = (0x"+(B+f.site+4).toString(16)+" + R["+f.reg+"]) & ~0x1;"),
            "computed transfer must retain the stock register effect");
    }
    fs.writeFileSync(probe,`
package com.gba2apk.game;
final class Probe {
    static void eq(int actual,int expected,String label) {
        if(actual!=expected)throw new AssertionError(label+": "+Integer.toHexString(actual));
    }
    public static void main(String[] a) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached policy");
        Game g=new Game(new byte[0]);
        if(${f.unknown}) { g.R[0]=0x02000040; g.ww(0x02000040,${f.disp}); }
        final int[] observed={0,0};
        g.blockObserver=key->{ if(key==${f.key}) { observed[0]++; observed[1]=g.CPSR; } };
        boolean refused=false;
        try { g.stepLogicFrame(128); }
        catch(IllegalStateException e){
            if(!${missing}||!e.getMessage().startsWith("bloque sin traducir PC=${(B+f.target).toString(16)} modo=Thumb")) throw e;
            eq(g.R[15],${B+f.target},"PC at refusal");
            refused=true;
        }
        if(refused!=${missing})throw new AssertionError("unexpected stop status");
        eq(observed[0],1,"target dispatch attempts");
        eq(observed[1],${f.unknown?"0x0000003f":"0x8000003f"},"CPSR at target");
        eq(g.R[${f.reg}],${f.disp},"producer result");
        eq(g.R[7],refused?0:0x45,"target marker");
    }
}`);
    const bin=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
    run(root,bin,["-Xmx240m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...java,...files(path.join(root,"java/src/com/gba2apk/game")),probe]);
    run(root,bin,["-Xmx96m","-cp",classes,"com.gba2apk.game.Probe"]);
    return byName;
}
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"thumb-add-pc-slice-"));
try{
    for(const layout of layouts){
        verify(layout,"direct",false,temp);
        verify(layout,"negative",false,temp);
        verify(layout,"negative",true,temp);
        const stockUnknown=verify(layout,"unknown",false,temp),candidateUnknown=verify(layout,"unknown",true,temp);
        assert.deepEqual(candidateUnknown,stockUnknown,"unknown producer must preserve all emitted Java");
    }
    console.log("Thumb ADD PC slice: 10 detached JVM cases; 2 signed destinations added, 2 unknown Java outputs byte-identical");
}finally{fs.rmSync(temp,{recursive:true,force:true});}

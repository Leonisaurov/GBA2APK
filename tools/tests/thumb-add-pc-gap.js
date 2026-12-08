"use strict";
// Original encoded Thumb high ADD-to-PC. This harness records a known
// stock discovery gap; --expect-translated is the same future acceptance gate.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=process.env.GBA_ADD_PC_TEST_ROOT||path.resolve(__dirname,"../..");
const expectTranslated=process.argv.includes("--expect-translated");
const B=0x08000000;
const layouts=[{entry:0x202,reg:3,displacement:0x40},{entry:0x244,reg:5,displacement:0x45}];

function fixture({entry,reg,displacement},shape){
    const rom=Buffer.alloc(0x800,0xff),h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v>>>0,p);
    const adjacent=shape==="adjacent",site=entry+(adjacent?2:4),target=(site+4+displacement)&~1;
    w(0,0xea00002e);rom[0xb2]=0x96;
    w(0xc0,0xe59f6000);w(0xc4,0xe12fff16);w(0xc8,B+entry+1);
    h(entry,0x2000|(reg<<8)|displacement); // MOVS reg,#disp
    if(!adjacent)h(entry+2,0x46c0);        // MOV r8,r8 changes neither offset nor flags
    h(site,shape==="direct"?0xe000|(((target-site-4)>>1)&2047):0x4487|(reg<<3));
    h(target,0x2745);h(target+2,0xdf03);h(target+4,0xe7fe); // MOVS marker, STOP, terminal B
    // There must be no cartridge pointer to the destination; the only
    // cartridge pointer in this fixture is the reset mode-switch literal.
    const targetKey=(B+target+1)>>>0;
    for(let p=0;p+4<=rom.length;p++)
        assert.notEqual(rom.readUInt32LE(p),targetKey,"unexpected pointer to target");
    return {rom,site,target,targetKey,reg,displacement};
}

const sources=p=>fs.readdirSync(p).filter(x=>x.endsWith(".java")).map(x=>path.join(p,x));
function run(exe,args){
    try{return execFileSync(exe,args,{cwd:root,encoding:"utf8",maxBuffer:5*1024*1024,stdio:["ignore","pipe","pipe"]});}
    catch(e){throw Error((e.stdout||"")+(e.stderr||"")||e.message);}
}
function verify(layout,shape,temp){
    const {rom,target,targetKey,reg,displacement}=fixture(layout,shape),
        dir=fs.mkdtempSync(path.join(temp,"case-")),input=path.join(dir,"fixture.gba"),
        output=path.join(dir,"out"),classes=path.join(dir,"classes"),probe=path.join(dir,"Probe.java");
    const missing=shape==="nonadjacent"&&!expectTranslated;
    fs.writeFileSync(input,rom);fs.mkdirSync(classes);
    run(process.execPath,["tools/recompiler.js",input,"64","--profile","tools/profile-empty.json",
        "--java-dir",output,"--no-cartridge",...(expectTranslated?["--prove-thumb-add-pc-slice"]:[])]);fs.unlinkSync(input);
    const java=sources(output),blocks=java.filter(x=>/^JavaBlock.*\.java$/.test(path.basename(x)))
        .map(x=>fs.readFileSync(x,"utf8")).join("\n");
    assert.equal(blocks.includes("case 0x"+targetKey.toString(16)+":"),!missing,
        shape+" AOT dispatch key at 0x"+targetKey.toString(16));
    fs.writeFileSync(probe,`
package com.gba2apk.game;
final class Probe {
    static void eq(int actual,int expected,String label) {
        if(actual!=expected)throw new AssertionError(label+": "+Integer.toHexString(actual));
    }
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached policy");
        Game g=new Game(new byte[0]);
        final int[] atEntry={0,0};
        g.blockObserver=key->{
            if(key==${targetKey}){ atEntry[0]++; atEntry[1]=g.CPSR; }
        };
        boolean refused=false;
        try{g.stepLogicFrame(128);}
        catch(IllegalStateException e){
            if(!${missing}||!e.getMessage().startsWith("bloque sin traducir PC=${(B+target).toString(16)} modo=Thumb"))throw e;
            eq(g.R[15],${B+target},"PC of missing target");
            refused=true;
        }
        if(refused!=${missing})throw new AssertionError("unexpected run outcome");
        eq(atEntry[0],1,"target dispatch attempt");
        eq(atEntry[1],0x3f,"CPSR before any target instruction");
        eq(g.R[${reg}],${displacement},"native MOVS source register");
        eq(g.R[7],refused?0:0x45,"target marker");
    }
}`);
    const javaBin=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
    run(javaBin,["-Xmx240m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...java,...sources(path.join(root,"java/src/com/gba2apk/game")),probe]);
    run(javaBin,["-Xmx96m","-cp",classes,"com.gba2apk.game.Probe"]);
}
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"thumb-add-pc-gap-"));
try{
    for(const layout of layouts)for(const shape of ["adjacent","direct","nonadjacent"])
        verify(layout,shape,temp);
    console.log(expectTranslated?"Thumb ADD-PC: six detached JVM paths pass":
        "Thumb ADD-PC: four exact detached JVM controls; two non-adjacent targets absent, exact stops");
}finally{fs.rmSync(temp,{recursive:true,force:true});}

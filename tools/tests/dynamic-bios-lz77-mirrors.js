"use strict";

// Real ARM/Thumb SWI12 on aligned RAM packets and explicit VRAM mappings.
// Historical mGBA HLE ROM-input evidence is used only for the known
// canonical-end odd-tail difference, never inferred for mirror inputs.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=process.env.GBA_LZ_MIRROR_ROOT||path.resolve(__dirname,"../..");
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const javaSources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).sort().map(n=>path.join(d,n));
function run(exe,args) {
    const r=spawnSync(exe,args,{cwd:root,encoding:"utf8",maxBuffer:8*1024*1024});
    if(r.error)throw r.error;
    assert.equal(r.status,0,r.stdout+r.stderr);
    return r.stdout;
}
function fixture(thumb) {
    const rom=Buffer.alloc(0x400,0xff),w=(at,v)=>rom.writeUInt32LE(v>>>0,at),
        h=(at,v)=>rom.writeUInt16LE(v,at);
    w(0,0xea00002e);rom[0xb2]=0x96;
    if(thumb) {
        w(0xc0,0xe59f6000);w(0xc4,0xe12fff16);w(0xc8,0x08000163);
        [0xdf12,0x271b,0xdf03,0xe7fe].forEach((x,i)=>h(0x162+2*i,x));
    }else{
        [0xef120000,0xe3a0701b,0xef030000,0xeafffffe].forEach((x,i)=>w(0xc0+4*i,x));
    }
    return rom;
}
function probe(thumb,detached,work) {
    const rootDir=path.join(work,(thumb?"thumb":"arm")+(detached?"-detached":"-attached")),cart=path.join(rootDir,"input.gba"),
        out=path.join(rootDir,"out"),classes=path.join(rootDir,"classes"),
        probeFile=path.join(rootDir,"LzMirrorProbe.java");
    fs.mkdirSync(classes,{recursive:true});
    fs.writeFileSync(cart,fixture(thumb));
    run(process.execPath,["tools/recompiler.js",cart,"96","--profile","tools/profile-empty.json",
        "--java-dir",out,...(detached?["--no-cartridge"]:[])]);
    if(detached)fs.unlinkSync(cart);
    fs.writeFileSync(probeFile,`
package com.gba2apk.game;
import java.util.Arrays;
import java.nio.file.Files;
import java.nio.file.Paths;
final class LzMirrorProbe {
    static final int VRAM=0x06000000, END=0x06018000, SRC=0x020003c0;
    static final int[] PAYLOAD={0xad,0x7b,0x62,0x95};
    static void check(boolean ok,String what){if(!ok)throw new AssertionError(what);}
    static void test(byte[] rom,int dst,int size,int first,int second,boolean reject,boolean paired,String label){
        Game g=new Game(rom);
        for(int i=0;i<g.vram.length;i++)g.vram[i]=(byte)(i*29+17);
        int[] packet={0x10,size,0,0,0,0xad,0x7b,0x62,0x95};
        for(int i=0;i<packet.length;i++)g.wb(SRC+i,packet[i]);
        g.R[0]=SRC;g.R[1]=dst;g.R[2]=0x55;g.R[3]=0xa6;
        byte[] expected=g.vram.clone(), wr=g.ewram.clone();
        String failure=null;
        try {g.stepLogicFrame(256);}catch(IllegalStateException e){failure=e.getMessage();}
        if(reject){
            check(failure!=null&&failure.startsWith(label+" PC="),"rejection at unexpected stage: "+failure);
            check(g.R[7]==0,"rejected before guest continuation");
        }else{
            check(failure==null,label+": "+failure);
            int writes=paired?size&~1:(size+1)&~1;
            for(int i=0;i<writes;i++){
                int p=i<2?first+i:second+i-2;
                expected[p]=(byte)(i<size?PAYLOAD[i]:0);
            }
            check(g.R[7]==0x1b,"guest continuation");
        }
        check(Arrays.equals(expected,g.vram),label+": exact VRAM physical layout and no other writes");
        check(Arrays.equals(wr,g.ewram),label+": source untouched");
        check(g.R[0]==(paired&&!reject?SRC+5+size:SRC)&&g.R[1]==(paired&&!reject?dst+size:dst),
            label+": source/destination pointer contract");
        check(g.R[2]==0x55&&g.R[3]==0xa6,"guard unrelated registers");
        check((g.CPSR&32)==${thumb?32:0},"ISA state");
    }
    public static void main(String[] a)throws Exception {
        boolean detached=Program.NO_CARTRIDGE;
        check(detached==${detached},"cartridge policy");
        byte[] rom=detached?new byte[0]:Files.readAllBytes(Paths.get(a[0]));
        String outOfRange="destino de compresión BIOS fuera de búfer", mirror="búfer BIOS fuera de memoria de recursos";
        test(rom,END-2,2,0x17ffe,0,false,true,"last canonical halfword");
        test(rom,END-2,3,0x17ffe,0x10000,detached,false,
            detached?outOfRange:"odd canonical crossing legacy writes in first mirror");
        test(rom,END-2,4,0x17ffe,0x10000,detached,false,
            detached?outOfRange:"even canonical crossing legacy writes in first mirror");
        test(rom,END+2,3,0x10002,0x10004,detached,false,
            detached?mirror:"first mirror uses aliased OBJ bank");
        test(rom,0x0601fffe,4,0x17ffe,0,detached,false,
            detached?mirror:"end of mirror wraps into beginning of next view");
        System.out.println("5 exact physical/virtual boundary outcomes");
    }
}
`);
    run(java,["-Xmx260m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...javaSources(out),
        ...javaSources(path.join(root,"java/src/com/gba2apk/game")),probeFile]);
    assert.equal(run(java,["-Xmx128m","-cp",classes,"com.gba2apk.game.LzMirrorProbe",cart]).trim(),
        "5 exact physical/virtual boundary outcomes");
}
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-lz-mirror-"));
try {
    for(const thumb of [false,true])for(const detached of [true,false])probe(thumb,detached,temp);
    console.log("SWI12 ARM/Thumb: 20 exact physical/virtual boundary outcomes in detached and attached Java");
}finally{fs.rmSync(temp,{recursive:true,force:true});}

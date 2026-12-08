"use strict";

// SWI14 in canonical same-bank WRAM. Compare whole physical output bank and
// distinct consumed-input pointers against explicitly calculated streaming
// cases from primary mGBA HLE _unRl. Does not assert hardware results.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=process.env.GBA_RLE14_OVERLAP_ROOT||path.resolve(__dirname,"../..");
const live=process.argv.includes("--expect-live-reference");
const disjoint=live||process.argv.includes("--expect-disjoint-reference");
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
        [0xdf14,0x271b,0xdf03,0xe7fe].forEach((x,i)=>h(0x162+2*i,x));
    }else{
        [0xef140000,0xe3a0701b,0xef030000,0xeafffffe].forEach((x,i)=>w(0xc0+4*i,x));
    }
    return rom;
}
function probe(thumb,detached,work) {
    const rootDir=path.join(work,(thumb?"thumb":"arm")+(detached?"-detached":"-attached")),cart=path.join(rootDir,"input.gba"),
        out=path.join(rootDir,"out"),classes=path.join(rootDir,"classes"),
        probeFile=path.join(rootDir,"RleSameBankProbe.java");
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
final class RleSameBankProbe {
    static final int E=0x02000000, I=0x03000000;
    static final boolean LIVE=${live}, DISJOINT=${disjoint};
    static void check(boolean ok,String what){if(!ok)throw new AssertionError(what);}
    static boolean ext(int a){return a<I;}
    static byte[] bank(Game g,int a){return ext(a)?g.ewram:g.iwram;}
    static int phys(int a){return a-(ext(a)?E:I);}
    static void scenario(byte[] rom,int from,int to,boolean useLive,int[] encoded,
                         int[] snapshot,int[] streaming,int used, String label){
        Game g=new Game(rom);
        Arrays.fill(g.ewram,(byte)0xc7);Arrays.fill(g.iwram,(byte)0x78);
        int aligned=phys(from),size=snapshot.length;
        byte[] data=bank(g,from);
        data[aligned]=(byte)0x30;
        data[aligned+1]=(byte)size;data[aligned+2]=0;data[aligned+3]=0;
        for(int i=0;i<encoded.length;i++)data[aligned+4+i]=(byte)encoded[i];
        g.R[0]=from;g.R[1]=to;g.R[2]=0x55;g.R[3]=0xa6;
        byte[] e=g.ewram.clone(),i=g.iwram.clone(),target=ext(to)?e:i;
        int[] result=useLive?streaming:snapshot;
        int len=useLive?(size+3)&~3:size;
        for(int j=0;j<len;j++)target[phys(to)+j]=(byte)(j<size?result[j]:0);
        g.stepLogicFrame(256);
        check(Arrays.equals(e,g.ewram)&&Arrays.equals(i,g.iwram),label+": exact actual destination/source image");
        check(g.R[0]==(useLive?from+used:from)&&g.R[1]==(useLive?to+len:to),label+": virtual pointers");
        check(g.R[2]==0x55&&g.R[3]==0xa6&&g.R[7]==0x1b,label+": continuation and untouched registers");
        check((g.CPSR&32)==${thumb?32:0},"ISA mode");
    }
    public static void main(String[] a)throws Exception{
        check(Program.NO_CARTRIDGE==${detached},"cartridge policy");
        byte[] rom=Program.NO_CARTRIDGE?new byte[0]:Files.readAllBytes(Paths.get(a[0]));
        for(int bank:new int[]{E,I}){
            int src=bank+0x480;
            // Known-good separation in one bus bank does not need streaming.
            scenario(rom,src,src+0x61,DISJOINT,new int[]{1,0xa3,0x5c},
                new int[]{0xa3,0x5c},new int[]{0xa3,0x5c},7,"disjoint within same physical bank");
            // A single raw store overwrites each next literal before it is read.
            scenario(rom,src,src+6,LIVE,new int[]{3,0xa1,0xb2,0xc3,0xd4},
                new int[]{0xa1,0xb2,0xc3,0xd4},new int[]{0xa1,0xa1,0xa1,0xa1},9,"overwrites unread literal");
            // First run overwrites the next token control (01 -> 80). The live
            // decoder reads a repeat token, consumes one fewer encoded byte
            // than the snapshot decode, and pads output to eight bytes.
            scenario(rom,src,src+6,LIVE,new int[]{0x80,0x80,1,0x35,0x6a},
                new int[]{0x80,0x80,0x80,0x35,0x6a},new int[]{0x80,0x80,0x80,0x80,0x80},8,"overwrites unread control");
            // Overlap of consumed header only is not a read hazard, but the
            // padding byte still participates in the same physical extent.
            scenario(rom,src,src-2,LIVE,new int[]{0x80,0x6b},
                new int[]{0x6b,0x6b,0x6b},new int[]{0x6b,0x6b,0x6b},6,"overlap after header consumed");
        }
        System.out.println("SWI14 eight same-bank outcomes");
    }
}
`);
    run(java,["-Xmx260m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...javaSources(out),
        ...javaSources(path.join(root,"java/src/com/gba2apk/game")),probeFile]);
    assert.equal(run(java,["-Xmx128m","-cp",classes,"com.gba2apk.game.RleSameBankProbe",cart]).trim(),
        "SWI14 eight same-bank outcomes");
}
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-rle14-overlap-"));
try {
    for(const thumb of [false,true])for(const detached of [true,false])probe(thumb,detached,temp);
    console.log("SWI14: 32 same-bank outcomes ("+(live?"streaming reference":disjoint?"disjoint reference":"baseline")+")");
}finally{fs.rmSync(temp,{recursive:true,force:true});}

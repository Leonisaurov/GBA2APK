"use strict";

// SWI 0x15 width-two RLE using original encoded ARM/Thumb instructions.
// Expected padding and consumed input come from mGBA's HLE _unRl width 2;
// malformed input checks are local defensive contracts, not BIOS claims.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=process.env.GBA_RLE15_ROOT||path.resolve(__dirname,"../..");
const flags=process.argv.slice(2),mode=flags.find(a=>a.startsWith("--")),tools=flags.filter(a=>!a.startsWith("--"));
assert.ok(tools.length<=1&&flags.length===tools.length+Number(!!mode)&&
    (!mode||mode==="--legacy-baseline"||mode==="--expect-reference"),
    "usage: node dynamic-bios-rle-vram.js [trusted-mGBA-oracle] [--legacy-baseline]");
const expectReference=mode!=="--legacy-baseline";
const oracle=tools[0]&&path.resolve(tools[0]);
assert.ok(!oracle||expectReference,"legacy mode does not compare with the current oracle");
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
        [0xdf15,0x271b,0xdf03,0xe7fe].forEach((x,i)=>h(0x162+2*i,x));
    }else{
        [0xef150000,0xe3a0701b,0xef030000,0xeafffffe].forEach((x,i)=>w(0xc0+4*i,x));
    }
    return rom;
}
function probe(thumb,detached,work) {
    const rootDir=path.join(work,(thumb?"thumb":"arm")+(detached?"-detached":"-attached")),cart=path.join(rootDir,"input.gba"),
        out=path.join(rootDir,"out"),classes=path.join(rootDir,"classes"),
        probeFile=path.join(rootDir,"RleVramProbe.java");
    fs.mkdirSync(classes,{recursive:true});
    fs.writeFileSync(cart,fixture(thumb));
    run(process.execPath,["tools/recompiler.js",cart,"96","--profile","tools/profile-empty.json",
        "--java-dir",out,...(detached?["--no-cartridge"]:[])]);
    const expected=detached&&oracle?run(oracle,[cart,thumb?"thumb":"arm"]).trim().split("\n").sort():null;
    if(detached)fs.unlinkSync(cart);
    fs.writeFileSync(probeFile,`
package com.gba2apk.game;
import java.util.Arrays;
import java.nio.file.Files;
import java.nio.file.Paths;
final class RleVramProbe {
    static final int E=0x02000000, I=0x03000000, V=0x06000000, VEND=0x06018000;
    static final boolean REF=${expectReference};
    static void check(boolean ok,String what){if(!ok)throw new AssertionError(what);}
    static final int[][] PACKETS={
        {0,0xa3},
        {1,0xa3,0x5c},
        {0x80,0xb9},
        {0x80,0xb9,0,0x53},
        {1,0xa3,0x5c,0x80,0xb9},
        {0x83,0x93},
        {0x80,0xb9,3,0x13,0x24,0x35,0x46}
    };
    static final int[][] EXPECTED={
        {0xa3},
        {0xa3,0x5c},
        {0xb9,0xb9,0xb9},
        {0xb9,0xb9,0xb9,0x53},
        {0xa3,0x5c,0xb9,0xb9,0xb9},
        {0x93,0x93,0x93,0x93,0x93,0x93},
        {0xb9,0xb9,0xb9,0x13,0x24,0x35,0x46}
    };
    static boolean ext(int a){return a<I;}
    static byte[] bank(Game g,int a){return ext(a)?g.ewram:g.iwram;}
    static int phys(int a){return a-(ext(a)?E:I);}
    static Game seed(byte[] rom,int from,int to,int size,int[] encoded){
        Game g=new Game(rom);
        Arrays.fill(g.ewram,(byte)0xc7);Arrays.fill(g.iwram,(byte)0x78);
        for(int j=0;j<g.vram.length;j++)g.vram[j]=(byte)(0x31+13*j);
        int aligned=from>=V?from-V:phys(from);
        byte[] data=from>=V?g.vram:bank(g,from);
        data[aligned]=(byte)0x30;
        data[aligned+1]=(byte)size;data[aligned+2]=0;data[aligned+3]=0;
        for(int i=0;i<encoded.length;i++)data[aligned+4+i]=(byte)encoded[i];
        g.R[0]=from;g.R[1]=to;g.R[2]=0x55;g.R[3]=0xa6;
        return g;
    }
    static String invoke(Game g){
        try {g.stepLogicFrame(256);return null;}catch(IllegalStateException e){return e.getMessage();}
    }
    static void positive(byte[] rom,int src,int dst,int[] input,int[] expected,boolean reference){
        int size=expected.length;
        Game g=seed(rom,src,dst,size,input);
        byte[] e=g.ewram.clone(),i=g.iwram.clone(),target=g.vram.clone();
        int offset=dst-V,full=size&~1,logical=(size+3)&~3;
        for(int j=0;j<full;j++)target[offset+j]=(byte)expected[j];
        if(reference){
            // Leave the halfword with an unpaired terminal byte entirely untouched.
            for(int j=(size+1)&~1;j<logical;j++)target[offset+j]=0;
        }else if((size&1)!=0){
            target[offset+full]=(byte)expected[full];target[offset+full+1]=0;
        }
        String error=invoke(g);
        check(error==null,"positive decode: "+error);
        check(Arrays.equals(e,g.ewram)&&Arrays.equals(i,g.iwram)&&Arrays.equals(target,g.vram),
            "whole banks: data, skipped halfword, padding and guards");
        check(g.R[0]==(reference?src+4+input.length:src)&&g.R[1]==(reference?dst+logical:dst),"R0/R1");
        check(g.R[2]==0x55&&g.R[3]==0xa6&&g.R[7]==0x1b,"unrelated registers and guest continuation");
        check((g.CPSR&32)==${thumb?32:0},"ISA mode");
        if(Program.NO_CARTRIDGE&&reference) {
            System.out.printf("%08x %08x %08x %08x",src,dst,g.R[0],g.R[1]);
            for(int j=dst-2;j<dst+logical;j+=2)System.out.printf(" %04x",g.rh(j));
            System.out.println();
        }
    }
    static void reject(byte[] rom,int src,int dst,int size,int[] input,String reason){
        Game g=seed(rom,src,dst,size,input);
        byte[] e=g.ewram.clone(),i=g.iwram.clone(),v=g.vram.clone();
        String error=invoke(g);
        check(error!=null&&error.startsWith(reason+" PC="),"refusal: "+error);
        check(Arrays.equals(e,g.ewram)&&Arrays.equals(i,g.iwram)&&Arrays.equals(v,g.vram),"atomic rejection");
        check(g.R[0]==src&&g.R[1]==dst&&g.R[2]==0x55&&g.R[3]==0xa6&&g.R[7]==0,"unchanged registers and no continuation");
    }
    public static void main(String[] a)throws Exception{
        check(Program.NO_CARTRIDGE==${detached},"cartridge policy");
        byte[] rom=Program.NO_CARTRIDGE?new byte[0]:Files.readAllBytes(Paths.get(a[0]));
        for(int j=0;j<PACKETS.length;j++){
            // Halfword aligned but not word aligned distinguishes size-relative padding.
            positive(rom,E+0x3c0,V+0x1922,PACKETS[j],EXPECTED[j],REF);
            positive(rom,I+0x1960,V+0x03c2,PACKETS[j],EXPECTED[j],REF);
        }
        for(int j=0;j<4;j++)positive(rom,I+0x1960,VEND-4,PACKETS[j],EXPECTED[j],REF);
        // VRAM input can overlap unread bytes; exclude legacy snapshot
        // behavior from the disjoint acceptance contract.
        positive(rom,V+0x480,V+0x486,new int[]{3,0xa1,0xb2,0xc3,0xd4},
            new int[]{0xa1,0xb2,0xc3,0xd4},false);
        if(Program.NO_CARTRIDGE){
            String source="flujo de compresión BIOS fuera de búfer", dest="destino de compresión BIOS fuera de búfer";
            reject(rom,E+0x3fffc,V+0x1922,1,new int[0],source);
            reject(rom,E+0x3fff8,V+0x1922,5,new int[]{4,0xa3,0x5c,0x53},source);
            reject(rom,I+0x7ef8,V+0x03c2,5,new int[]{1,0x19,0x44,0x80},source);
            reject(rom,E+0x3c0,V+0x03c1,2,PACKETS[1],dest);
            reject(rom,E+0x3c0,VEND,2,PACKETS[1],"búfer BIOS fuera de memoria de recursos");
            reject(rom,E+0x3c0,VEND-2,4,PACKETS[3],dest);
            if(REF){
                reject(rom,I+0x1960,VEND-2,1,PACKETS[0],dest);
                reject(rom,I+0x1960,VEND-2,2,PACKETS[1],dest);
            }else{
                positive(rom,I+0x1960,VEND-2,PACKETS[0],EXPECTED[0],false);
                positive(rom,I+0x1960,VEND-2,PACKETS[1],EXPECTED[1],false);
            }
        }
        System.out.println("SWI15 paired payload and explicit padding outcomes");
    }
}
`);
    run(java,["-Xmx260m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...javaSources(out),
        ...javaSources(path.join(root,"java/src/com/gba2apk/game")),probeFile]);
    const lines=run(java,["-Xmx128m","-cp",classes,"com.gba2apk.game.RleVramProbe",cart]).trim().split("\n");
    assert.equal(lines.pop(),"SWI15 paired payload and explicit padding outcomes");
    assert.equal(lines.length,detached&&expectReference?18:0);
    if(expected)assert.deepEqual(lines.sort(),expected);
}
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-rle15-"));
try {
    for(const thumb of [false,true])for(const detached of [true,false])probe(thumb,detached,temp);
    console.log("SWI15 ARM/Thumb: 72 positive payload/padding controls, 4 legacy overlaps, 6 truncations, 10 boundary controls ("+(expectReference?"reference":"baseline")+")");
    if(oracle)console.log("36 detached ARM/Thumb cases matched the stock mGBA HLE bytes and consumed positions exactly");
}finally{fs.rmSync(temp,{recursive:true,force:true});}

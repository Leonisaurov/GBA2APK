"use strict";

// SWI 0x14 width-one RLE using original encoded ARM/Thumb instructions.
// Expected padding and consumed input come from mGBA's HLE _unRl width 1;
// malformed input checks are local defensive contracts, not BIOS claims.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=process.env.GBA_RLE14_ROOT||path.resolve(__dirname,"../..");
const expectReference=process.argv.includes("--expect-reference");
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
        probeFile=path.join(rootDir,"RleWramProbe.java");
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
final class RleWramProbe {
    static final int E=0x02000000, I=0x03000000;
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
        int aligned=phys(from);
        byte[] data=bank(g,from);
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
        byte[] e=g.ewram.clone(),i=g.iwram.clone(),target=ext(dst)?e:i;
        int written=reference?(size+3)&~3:size;
        for(int j=0;j<written;j++)target[phys(dst)+j]=(byte)(j<size?expected[j]:0);
        String error=invoke(g);
        check(error==null,"positive decode: "+error);
        check(Arrays.equals(e,g.ewram)&&Arrays.equals(i,g.iwram),"whole banks: data, padding and guards");
        check(g.R[0]==(reference?src+4+input.length:src)&&g.R[1]==(reference?dst+written:dst),"R0/R1");
        check(g.R[2]==0x55&&g.R[3]==0xa6&&g.R[7]==0x1b,"unrelated registers and guest continuation");
        check((g.CPSR&32)==${thumb?32:0},"ISA mode");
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
            // Raw odd destination differentiates relative padding from align-to-address.
            positive(rom,E+0x3c0,I+0x1921,PACKETS[j],EXPECTED[j],REF);
            positive(rom,I+0x1960,E+0x3c1,PACKETS[j],EXPECTED[j],REF);
        }
        // Same-bank physical overlap: live decoding could overwrite a
        // later unread literal. Leave the existing unpadded snapshot
        // behavior out of the disjoint extension rather than claiming parity.
        positive(rom,E+0x480,E+0x486,new int[]{3,0xa1,0xb2,0xc3,0xd4},
            new int[]{0xa1,0xb2,0xc3,0xd4},false);
        if(Program.NO_CARTRIDGE){
            String source="flujo de compresión BIOS fuera de búfer";
            reject(rom,E+0x3fffc,I+0x1921,1,new int[0],source);
            reject(rom,E+0x3fff8,I+0x1921,5,new int[]{4,0xa3,0x5c,0x53},source);
            reject(rom,I+0x7ef8,E+0x3c1,5,new int[]{0,0x19,0,0x44},source);
            if(REF){
                String dest="destino de compresión BIOS fuera de búfer";
                reject(rom,I+0x1960,E+0x3fffe,2,PACKETS[1],dest);
                reject(rom,E+0x3c0,I+0x7efe,2,PACKETS[1],dest);
            }else{
                positive(rom,I+0x1960,E+0x3fffe,PACKETS[1],EXPECTED[1],false);
                positive(rom,E+0x3c0,I+0x7efe,PACKETS[1],EXPECTED[1],false);
            }
        }
        System.out.println("SWI14 preserve and padding outcomes");
    }
}
`);
    run(java,["-Xmx260m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...javaSources(out),
        ...javaSources(path.join(root,"java/src/com/gba2apk/game")),probeFile]);
    assert.equal(run(java,["-Xmx128m","-cp",classes,"com.gba2apk.game.RleWramProbe",cart]).trim(),
        "SWI14 preserve and padding outcomes");
}
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-rle14-"));
try {
    for(const thumb of [false,true])for(const detached of [true,false])probe(thumb,detached,temp);
    console.log("SWI14 ARM/Thumb: 56 literal/run padding, 4 legacy overlaps, 6 truncations, 4 padded-boundary controls ("+(expectReference?"reference":"baseline")+")");
}finally{fs.rmSync(temp,{recursive:true,force:true});}

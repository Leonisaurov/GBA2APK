"use strict";

// Scope: disjoint E/IWRAM literal packets into the last canonical VRAM
// halfword. The checked-in ROM-input mGBA HLE fixture gives the expected
// memories and R0/R1 offsets. A separate VRAM alias input case demonstrates
// why the same contract must not be applied to overlapping VRAM source.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=process.env.GBA_LZ_PHYSICAL_ROOT||path.resolve(__dirname,"../..");
const flags=process.argv.slice(2),mode=flags.find(a=>a.startsWith("--")),
    tools=flags.filter(a=>!a.startsWith("--"));
assert.ok(tools.length<=1&&flags.length===tools.length+Number(!!mode)&&
    (!mode||mode==="--legacy-baseline"||mode==="--expect-reference"),
    "usage: node dynamic-bios-lz77-physical-window.js [trusted-mGBA-oracle] [--legacy-baseline]");
const expectReference=mode!=="--legacy-baseline";
const oracle=tools[0]&&path.resolve(tools[0]);
assert.ok(!oracle||expectReference,"legacy comparison does not use the current mGBA oracle");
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
        probeFile=path.join(rootDir,"LzPhysicalProbe.java");
    fs.mkdirSync(classes,{recursive:true});
    fs.writeFileSync(cart,fixture(thumb));
    run(process.execPath,["tools/recompiler.js",cart,"96","--profile","tools/profile-empty.json",
        "--java-dir",out,...(detached?["--no-cartridge"]:[])]);
    const expected=detached&&oracle?run(oracle,[cart,thumb?"thumb":"arm"]).trim():null;
    if(detached)fs.unlinkSync(cart);
    fs.writeFileSync(probeFile,`
package com.gba2apk.game;
import java.util.Arrays;
import java.nio.file.Files;
import java.nio.file.Paths;
final class LzPhysicalProbe {
    static final int VRAM=0x06000000, END=0x06018000, SRC_ALIAS=0x06010000;
    static final int[] PAYLOAD={0xad,0x7b,0x62,0x95};
    static void check(boolean ok,String what){if(!ok)throw new AssertionError(what);}
    static Game seed(byte[] rom,int src,int dst,int size){
        Game g=new Game(rom);
        for(int i=0;i<g.vram.length;i++)g.vram[i]=(byte)(i*29+17);
        int[] packet={0x10,size,0,0,0,0xad,0x7b,0x62,0x95};
        for(int i=0;i<packet.length;i++){
            if(src==SRC_ALIAS)g.vram[0x10000+i]=(byte)packet[i];
            else g.wb(src+i,packet[i]);
        }
        g.R[0]=src;g.R[1]=dst;
        return g;
    }
    static String invoke(Game g){
        try {g.stepLogicFrame(256);return null;}catch(IllegalStateException e){return e.getMessage();}
    }
    static void wr(byte[] raw,int at,int word){
        raw[at]=(byte)word;raw[at+1]=(byte)(word>>>8);
    }
    static void boundary(byte[] rom,int src,int size,boolean wantReference){
        // mGBA checked-in experiments/vram-lz77-rhino/check.sh variants 4/5/6.
        // There the source was ROM: we use only R0 consumed-byte delta, R1
        // and destination bytes as the target semantics with disjoint RAM.
        Game g=seed(rom,src,END-2,size);
        byte[] expected=g.vram.clone(),ew=g.ewram.clone(),iw=g.iwram.clone();
        boolean reject=Program.NO_CARTRIDGE&&(size==4||(size==3&&!wantReference));
        boolean oldCross=size>=3&&(!wantReference||size==4);
        String error=invoke(g);
        if(reject){
            check(error!=null&&error.startsWith("destino de compresión BIOS fuera de búfer PC="),
                "rejected at unexpected stage: "+error);
        }else{
            check(error==null,"physical window: "+error);
            if(size>=2)wr(expected,0x17ffe,PAYLOAD[0]|PAYLOAD[1]<<8);
            if(oldCross)wr(expected,0x10000,PAYLOAD[2]|(size==4?PAYLOAD[3]<<8:0));
        }
        check(Arrays.equals(expected,g.vram),"last pair / alias canaries");
        check(Arrays.equals(ew,g.ewram)&&Arrays.equals(iw,g.iwram),"packet bytes unchanged");
        boolean advance=!reject&&!oldCross;
        check(g.R[0]==(advance?src+5+size:src)&&g.R[1]==(advance?END-2+size:END-2),
            "virtual consumed input/output pointer");
        check(g.R[7]==(reject?0:0x1b),"guest continuation");
    }
    static void physicalModes(byte[] rom){
        final int[] sources={0x020003c0,0x03001960};
        for(int bank=0;bank<sources.length;bank++)for(int mode=0;mode<6;mode++)for(int size=1;size<=3;size++){
            int src=sources[bank],dst=END-2;
            Game g=seed(rom,src,dst,size);
            g.wh(0x04000000,mode);g.wh(dst,0xb386);g.wh(dst-2,0x7956);g.wh(0x06010000,0x9d80);
            check(invoke(g)==null,"RAM literal packet within a physical VRAM mode");
            check(g.rh(dst)==(size==1?0xb386:0x7bad)&&g.rh(dst-2)==0x7956&&g.rh(0x06010000)==0x9d80,
                "mode-dependent output and adjacent halfwords");
            check(g.R[0]==src+5+size&&g.R[1]==dst+size,"mode-dependent consumed offsets");
            System.out.printf("%d %d %d %04x %04x %04x %08x %08x%n",
                bank,mode,size,g.rh(dst),g.rh(dst-2),g.rh(0x06010000),g.R[0],g.R[1]);
        }
    }
    static void overlap(byte[] rom){
        // This starts in physical OBJ VRAM via canonical src and writes via
        // its mode-0 alias. Live bus loads would read 0x7b, not 0x62, as
        // third literal after store #1 overwrites byte +7 before that load.
        // mGBA upstream src/gba/bios.c:_unLz77 literal loop (load8 then
        // store16 per completed pair) provides the streaming distinction.
        // This is not an acceptance target for the disjoint-RAM correction.
        int dst=0x06018006;
        Game g=seed(rom,SRC_ALIAS,dst,4);
        byte[] expected=g.vram.clone();
        String error=invoke(g);
        if(Program.NO_CARTRIDGE){
            check(error!=null&&error.startsWith("búfer BIOS fuera de memoria de recursos PC="),"mirror refusal");
        }else{
            check(error==null,"VRAM legacy overlap: "+error);
            wr(expected,0x10006,0x7bad);wr(expected,0x10008,0x9562);
            byte[] streaming=expected.clone();wr(streaming,0x10008,0x957b);
            check(!Arrays.equals(streaming,g.vram),"control distinguishes streaming from snapshot");
        }
        check(Arrays.equals(expected,g.vram),"existing VRAM-overlap scope preserved");
        check(g.R[0]==SRC_ALIAS&&g.R[1]==dst,"VRAM-overlap pointer policy remains unchanged");
    }
    public static void main(String[] a)throws Exception{
        check(Program.NO_CARTRIDGE==${detached},"cartridge policy");
        byte[] rom=Program.NO_CARTRIDGE?new byte[0]:Files.readAllBytes(Paths.get(a[0]));
        for(int src:new int[]{0x020003c0,0x03001960})for(int size=1;size<=4;size++)
            boundary(rom,src,size,${expectReference});
        overlap(rom);
        if(Program.NO_CARTRIDGE&&${expectReference})physicalModes(rom);
        System.out.println("8 physical-window outcomes and one separate VRAM-alias overlap control");
    }
}
`);
    run(java,["-Xmx260m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...javaSources(out),
        ...javaSources(path.join(root,"java/src/com/gba2apk/game")),probeFile]);
    const lines=run(java,["-Xmx128m","-cp",classes,"com.gba2apk.game.LzPhysicalProbe",cart]).trim().split("\n");
    assert.equal(lines.pop(),"8 physical-window outcomes and one separate VRAM-alias overlap control");
    assert.equal(lines.length,detached&&expectReference?36:0);
    if(expected!==null)assert.equal(lines.join("\n"),expected);
}
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-lz-physical-"));
try {
    for(const thumb of [false,true])for(const detached of [true,false])probe(thumb,detached,temp);
    console.log("SWI12 ARM/Thumb: 32 physical-window outcomes and 4 separate alias-overlap controls ("+(expectReference?"reference":"baseline")+")");
    if(expectReference)console.log("72 detached safe physical-mode cases"+(oracle?", all exact against mGBA":""));
}finally{fs.rmSync(temp,{recursive:true,force:true});}

"use strict";

// Guest executes the real ARM/Thumb SWI 0x12. The harness seeds exact
// physical bytes at RAM/VRAM edges to isolate malformed virtual bounds.
// These are defensive runtime contracts, not new native BIOS claims.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=process.env.GBA_LZ_BOUNDS_ROOT||path.resolve(__dirname,"../..");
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
function probe(thumb,work) {
    const rootDir=path.join(work,thumb?"thumb":"arm"),cart=path.join(rootDir,"input.gba"),
        out=path.join(rootDir,"out"),classes=path.join(rootDir,"classes"),
        probeFile=path.join(rootDir,"LzBoundsProbe.java");
    fs.mkdirSync(classes,{recursive:true});
    fs.writeFileSync(cart,fixture(thumb));
    run(process.execPath,["tools/recompiler.js",cart,"96","--profile","tools/profile-empty.json",
        "--java-dir",out,"--no-cartridge"]);
    fs.unlinkSync(cart);
    fs.writeFileSync(probeFile,`
package com.gba2apk.game;
import java.util.Arrays;
final class LzBoundsProbe {
    static final int DST=0x06000602, END=0x06018000;
    static final int[] LIT3={0x10,3,0,0,0,0xad,0x7b,0x62};
    static final int[] LIT4={0x10,4,0,0,0,0xad,0x7b,0x62,0x95};
    static void check(boolean ok,String what){if(!ok)throw new AssertionError(what);}
    static Game initial(int src,int dst,int[] packet){
        Game g=new Game(new byte[0]);
        for(int i=0;i<g.vram.length;i++)g.vram[i]=(byte)(i*29+17);
        for(int i=0;i<15;i++)g.R[i]=0x10101010+i*123;
        g.R[0]=src;g.R[1]=dst;
        for(int i=0;i<packet.length;i++){
            int addr=src+i;
            if(addr>=0x06000000&&addr<END)g.vram[addr-0x06000000]=(byte)packet[i];
            else g.wb(addr,packet[i]);
        }
        return g;
    }
    static void refused(String scenario,int src,int dst,int[] packet,String reason) {
        Game g=initial(src,dst,packet);
        byte[] vram=g.vram.clone(),ewram=g.ewram.clone(),iwram=g.iwram.clone();
        // Separately capture the entry registers once dispatcher interworking
        // has initialized its banks and switched to the fixture's ISA.
        int[][] entry={null};
        g.blockObserver=key->{if(key==${thumb?0x08000163:0x080000c0})entry[0]=Arrays.copyOf(g.R,15);};
        String failure=null;
        try {g.stepLogicFrame(256);}catch(IllegalStateException e){failure=e.getMessage();}
        check(failure!=null&&failure.startsWith(reason+" PC="),scenario+": refused at wrong stage: "+failure);
        check(Arrays.equals(vram,g.vram)&&Arrays.equals(ewram,g.ewram)&&Arrays.equals(iwram,g.iwram),
                scenario+": rejected packet changed guest memory");
        check(entry[0]!=null&&Arrays.equals(entry[0],Arrays.copyOf(g.R,15)),scenario+": rejected packet changed live registers");
    }
    static void overlapLegacy() {
        int src=0x06000800,dst=src+4;
        Game g=initial(src,dst,LIT3);
        byte[] before=g.vram.clone();
        g.stepLogicFrame(256);
        int k=dst-0x06000000;
        before[k]=(byte)0xad;before[k+1]=(byte)0x7b;before[k+2]=(byte)0x62;before[k+3]=0;
        check(Arrays.equals(before,g.vram),"out-of-scope overlapping VRAM source must retain original store behavior");
        check(g.R[0]==src&&g.R[1]==dst&&g.R[7]==0x1b,"out-of-scope overlapping VRAM source must retain original registers");
        check((g.CPSR&32)==${thumb?32:0},"ISA state");
    }
    public static void main(String[] args) {
        check(Program.NO_CARTRIDGE,"detached program required");
        refused("missing flag",0x0203fffc,DST,new int[]{0x10,1,0,0},"flujo de compresión BIOS fuera de búfer");
        refused("missing literal after 3 valid literals",0x0203fff8,DST,
                new int[]{0x10,5,0,0,0,0xad,0x7b,0x62},"flujo de compresión BIOS fuera de búfer");
        refused("missing second back-reference byte",0x0203fff8,DST,
                new int[]{0x10,6,0,0,0x20,0xad,0x7b,0},"flujo de compresión BIOS fuera de búfer");
        refused("IWRAM guarded stack tail",0x03007ef8,DST,
                new int[]{0x10,5,0,0,0,0xad,0x7b,0x62},"flujo de compresión BIOS fuera de búfer");
        refused("invalid late distance",0x020003c0,DST,
                new int[]{0x10,5,0,0,0x40,0xad,0,2},"referencia LZ77 inválida");
        refused("bad type",0x020003c0,DST,new int[]{0x30,3,0,0},"cabecera o tamaño de compresión BIOS fuera de rango");
        refused("unaligned source",0x020003c1,DST,LIT3,"cabecera de compresión BIOS fuera de búfer");
        refused("missing final byte beyond canonical logical end",0x0203fff8,END-2,
                new int[]{0x10,5,0,0,0,0xad,0x7b,0x62},"destino de compresión BIOS fuera de búfer");
        refused("admitted odd tail cannot skip a truncated token",0x0203fff8,END-2,
                new int[]{0x10,3,0,0,0x20,0xad,0x7b,0},"flujo de compresión BIOS fuera de búfer");
        refused("even physical extent crosses canonical end",0x020003c0,END-2,LIT4,
                "destino de compresión BIOS fuera de búfer");
        overlapLegacy();
        System.out.println("10 atomic refusals and 1 separate legacy overlap control");
    }
}
`);
    run(java,["-Xmx260m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...javaSources(out),
        ...javaSources(path.join(root,"java/src/com/gba2apk/game")),probeFile]);
    assert.equal(run(java,["-Xmx128m","-cp",classes,"com.gba2apk.game.LzBoundsProbe"]).trim(),
        "10 atomic refusals and 1 separate legacy overlap control");
}
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-lz-bounds-"));
try {
    for(const thumb of [false,true])probe(thumb,temp);
    console.log("SWI12 ARM/Thumb: 20 atomic refusals, 2 separate legacy overlap controls");
}finally{fs.rmSync(temp,{recursive:true,force:true});}

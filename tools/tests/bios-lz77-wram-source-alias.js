"use strict";
// Java with real encoded SWI11 in both ISAs. The HLE expectations
// come from the order of memory reads and writes in pinned mGBA source;
// this test does not run mGBA or the physical BIOS.
// https://github.com/mgba-emu/mgba/blob/3a5e34be33dc7f8f707e5bc9db69e8a430046f21/src/gba/bios.c#L612-L697
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=process.env.GBA_LZ11_ALIAS_ROOT||path.resolve(__dirname,"../..");
const expectLive=process.argv.includes("--expect-alias-liveness");
const vectors=[
    {id:"output-feedback", packet:[0x10,5,0,0,0x40,0xad,0x10,0],
        dst:0x40, out:[0xad,0xad,0xad,0xad,0xad], advances:true},
    {id:"already-read-alias", packet:[0x10,5,0,0,0x40,0xad,0x10,0],
        dst:0, out:[0xad,0xad,0xad,0xad,0xad]},
    {id:"unread-canonical-alias", packet:[0x10,4,0,0,0,0x11,0x22,0x33,0x44],
        dst:7, out:[0x11,0x22,0x33,0x44], live:[0x11,0x22,0x11,0x22]},
    {id:"unread-mirror-alias", packet:[0x10,4,0,0,0,0x11,0x22,0x33,0x44],
        dst:7, out:[0x11,0x22,0x33,0x44], live:[0x11,0x22,0x11,0x22], mirror:true}
];
function fixture(thumb){
    const rom=Buffer.alloc(0x400,0xff),w=(a,v)=>rom.writeUInt32LE(v>>>0,a),h=(a,v)=>rom.writeUInt16LE(v,a);
    w(0,0xea00002e);rom[0xb2]=0x96;
    if(thumb){
        w(0xc0,0xe59f5000);w(0xc4,0xe12fff15);w(0xc8,0x0800015b);
        [0xdf11,0x271b,0xdf03,0xe7fe].forEach((op,i)=>h(0x15a+2*i,op));
    }else [0xef110000,0xe3a0701b,0xef030000,0xeafffffe].forEach((op,i)=>w(0xc0+4*i,op));
    return rom;
}
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
function run(exe,args){
    const r=spawnSync(exe,args,{cwd:root,encoding:"utf8",maxBuffer:4*1024*1024});
    if(r.error)throw r.error;
    assert.equal(r.status,0,r.stdout+r.stderr);
}
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-lz11-alias-"));
try{
    for(const thumb of [false,true])for(const detached of [false,true]){
        const dir=path.join(temp,(thumb?"thumb":"arm")+(detached?"-detached":"-attached")),gen=path.join(dir,"gen"),cls=path.join(dir,"classes"),
            cart=path.join(dir,"input.gba"),probe=path.join(dir,"Lz11AliasProbe.java"),src=thumb?0x03001240:0x02003200,
            mirror=thumb?0x8000:0x40000;
        fs.mkdirSync(cls,{recursive:true});fs.writeFileSync(cart,fixture(thumb));
        run(process.execPath,["tools/recompiler.js",cart,"96","--profile","tools/profile-empty.json",
            "--java-dir",gen,...(detached?["--no-cartridge"]:[])]);
        if(detached)fs.unlinkSync(cart);
        fs.writeFileSync(probe,`
package com.gba2apk.game;
import java.nio.file.*;
final class Lz11AliasProbe {
    static void eq(int got,int want,String label){
        if(got!=want)throw new AssertionError(label+": "+Integer.toHexString(got)+" != "+Integer.toHexString(want));
    }
    static void probe(byte[] cart,String name,int dst,int physical,int[] packet,int[] output,boolean advances,boolean refusal){
        if(Program.NO_CARTRIDGE!=${detached})throw new AssertionError("attachment constraint");
        Game g=new Game(cart);int src=${src};int[] expected=new int[80];
        for(int i=0;i<expected.length;i++){expected[i]=0x80+i;g.wb(src+i-4,expected[i]);}
        for(int i=0;i<packet.length;i++){g.wb(src+i,packet[i]);expected[i+4]=packet[i];}
        if(!refusal)for(int i=0;i<output.length;i++)expected[physical+i+4]=output[i];
        g.R[0]=src;g.R[1]=dst;
        boolean stopped=false;
        try{g.stepLogicFrame(256);}catch(IllegalStateException e){
            if(!refusal||!e.getMessage().startsWith("búfer BIOS fuera de memoria de recursos PC="))throw e;
            stopped=true;
        }
        if(stopped!=refusal)throw new AssertionError(name+" admission");
        for(int i=0;i<expected.length;i++)eq(g.rb(src+i-4),expected[i],name+" bank byte "+(i-4));
        if(!refusal)for(int i=0;i<output.length;i++)eq(g.rb(dst+i),output[i],name+" logical output "+i);
        eq(g.R[0],src+(advances?packet.length:0),name+" R0");
        eq(g.R[1],dst+(advances?output.length:0),name+" R1");
        eq(g.R[7],refusal?0:0x1b,name+" continuation");eq(g.CPSR&32,${thumb?32:0},name+" ISA");
    }
    public static void main(String[] args)throws Exception{
        byte[] cart=Program.NO_CARTRIDGE?new byte[0]:Files.readAllBytes(Paths.get(args[0]));
        ${vectors.map(v=>`probe(cart,"${v.id}",${src+v.dst+(v.mirror?mirror:0)},${v.dst},
            new int[]{${v.packet}},new int[]{${expectLive&&v.live&&!v.mirror?v.live:v.out}},${Boolean((expectLive&&!v.mirror)||v.advances)},${Boolean(detached&&v.mirror)});`).join("\n        ")}
    }
}`);
        run(java,["-Xmx256m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",cls,...sources(gen),
            ...sources(path.join(root,"java/src/com/gba2apk/game")),probe]);
        run(java,["-Xmx96m","-cp",cls,"com.gba2apk.game.Lz11AliasProbe",cart]);
    }
    console.log(expectLive?"SWI11 ARM/Thumb: 12 canonical overlap/control cases, 4 unchanged mirror controls":
        "SWI11 ARM/Thumb: 16 baseline overlap and control cases, attached and detached");
}finally{fs.rmSync(temp,{recursive:true,force:true});}

"use strict";

// Two real encoded SWIs (11h byte-LZ77 and 14h byte-RLE) selected by the
// guest. Source-derived mGBA HLE reference, not fresh mGBA/physical BIOS:
// https://github.com/mgba-emu/mgba/blob/3a5e34be33dc7f8f707e5bc9db69e8a430046f21/src/gba/bios.c#L612-L697
// and #L773-L846. Intact R2/R3 are today's project contract, not HLE parity.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=process.env.GBA_LZ_WRAM_ROOT||path.resolve(__dirname,"../..");
const expectLz=process.argv.includes("--expect-lz11-hle-effects");
const expectRle=process.argv.includes("--expect-rle14-hle-effects");
const vectors=[
    {id:"lz-one-odd",n:5,p:[0x40,0xad,0x10,0x00],b:[0xad,0xad,0xad,0xad,0xad]},
    {id:"lz-two-even",n:8,p:[0x20,0x73,0xa9,0x30,0x01],b:[0x73,0xa9,0x73,0xa9,0x73,0xa9,0x73,0xa9]},
    {id:"lz-three-odd",n:9,p:[0x10,0x14,0xf2,0x77,0x30,0x02],b:[0x14,0xf2,0x77,0x14,0xf2,0x77,0x14,0xf2,0x77]},
    {id:"lz-packet-rollover-odd",n:11,p:[0,1,2,3,4,5,6,7,0x80,0x80,0,0],
        b:[1,2,3,4,5,6,7,0x80,0x80,0x80,0x80]},
    {id:"rle-five-literals",n:5,p:[4,0x04,0x9c,0x82,0xab,0x73],b:[0x04,0x9c,0x82,0xab,0x73],rle:true},
    {id:"rle-mixed-repeat",n:7,p:[1,0x35,0x91,0x82,0xad],b:[0x35,0x91,0xad,0xad,0xad,0xad,0xad],rle:true},
    {id:"rle-four-aligned",n:4,p:[0x81,0xa9],b:[0xa9,0xa9,0xa9,0xa9],rle:true}
];
function fixture(thumb,src,dst){
    const rom=Buffer.alloc(0x400,0xff),
        word=(p,v)=>rom.writeUInt32LE(v>>>0,p),
        half=(p,v)=>rom.writeUInt16LE(v,p);
    word(0,0xea00002e);rom[0xb2]=0x96;
    // R6 selects between two real instructions in the guest.
    if(thumb){
        word(0xc0,0xe59f5000);word(0xc4,0xe12fff15);word(0xc8,0x0800015b);
        [0x4808,0x4908,0x2255,0x23a6,0x2e00,0xd101,0xdf11,0xe000,0xdf14,0x271b,0xdf03,0xe7fe]
            .forEach((ins,i)=>half(0x15a+2*i,ins));
        word(0x17c,src);word(0x180,dst);
    }else{
        [0xe59f0028,0xe59f1028,0xe3a02055,0xe3a030a6,0xe3560000,0x1a000001,
            0xef110000,0xea000000,0xef140000,0xe3a0701b,0xef030000,0xeafffffe,src,dst]
            .forEach((ins,i)=>word(0xc0+4*i,ins));
    }
    return rom;
}
function run(bin,args){
    const r=spawnSync(bin,args,{cwd:root,encoding:"utf8",maxBuffer:4*1024*1024});
    if(r.error)throw r.error;
    assert.equal(r.status,0,r.stdout+r.stderr);
}
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-lz-wram-"));
try{
    for(const thumb of [false,true]){
        const dir=path.join(tmp,thumb?"thumb":"arm"),gen=path.join(dir,"gen"),cls=path.join(dir,"classes"),
            cart=path.join(dir,"input.gba"),probe=path.join(dir,"LzWramProbe.java"),
            src=thumb?0x03001240:0x02002480,dst=thumb?0x02003801:0x03001703;
        fs.mkdirSync(cls,{recursive:true});fs.writeFileSync(cart,fixture(thumb,src,dst));
        run(process.execPath,["tools/recompiler.js",cart,"96","--profile","tools/profile-empty.json",
            "--java-dir",gen,"--no-cartridge"]);
        fs.unlinkSync(cart);
        fs.writeFileSync(probe,`
package com.gba2apk.game;
import java.io.*;
public final class LzWramProbe {
  static void eq(int actual,int expected,String label){
    if(actual!=expected)throw new AssertionError(label+": "+Integer.toHexString(actual)+" != "+Integer.toHexString(expected));
  }
  public static void main(String[] args)throws Exception{
    for(String name:args){
      if(!Program.NO_CARTRIDGE)throw new AssertionError("no-ROM policy");
      Game g=new Game(new byte[0]); int src=${src},dst=${dst};
      try(DataInputStream v=new DataInputStream(new FileInputStream(name))){
        int selector=v.readInt(),packed=v.readInt(),out=v.readInt(),sourceEnd=v.readInt(),destEnd=v.readInt();
        g.R[6]=selector;
        for(int i=0;i<packed;i++)g.wb(src+i,v.readUnsignedByte());
        g.wb(src+packed,0xde);
        for(int i=-2;i<out-2;i++)g.wb(dst+i,0x80|(i+32));
        g.stepLogicFrame(256);
        for(int i=-2;i<out-2;i++)eq(g.rb(dst+i),v.readUnsignedByte(),name+" byte "+i);
        eq(g.rb(src+packed),0xde,"source guard");
        eq(g.R[0],sourceEnd,name+" R0");
        eq(g.R[1],destEnd,name+" R1");
        eq(g.R[2],0x55,"R2 project contract");eq(g.R[3],0xa6,"R3 project contract");
        eq(g.R[7],0x1b,"original guest SWI continuation");
        eq(g.CPSR&32,${thumb?32:0},"ISA mode");
        eq(v.read(),-1,"fixture EOF");
      }
    }
  }
}`);
        run(java,["-Xmx260m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",cls,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),probe]);
        const inputs=vectors.map(v=>{
            assert.equal(v.b.length,v.n,"expected byte output size");
            const padded=v.rle?(v.n+3)&~3:v.n,outLen=padded+4;
            const want=Buffer.from(Array.from({length:outLen},(_,i)=>0x80|(i+30)));
            want.set(v.b,2);
            const expectReference=v.rle?expectRle:expectLz;
            if(expectReference&&v.rle)want.fill(0,2+v.n,2+padded);
            const head=Buffer.alloc(4);head.writeUInt32LE(v.n*256+(v.rle?0x30:0x10));
            const packet=Buffer.concat([head,Buffer.from(v.p)]),h=Buffer.alloc(20),file=path.join(dir,v.id+".bin");
            [Number(!!v.rle),packet.length,want.length,src+(expectReference?packet.length:0),
                dst+(expectReference?padded:0)].forEach((n,i)=>h.writeInt32BE(n,4*i));
            fs.writeFileSync(file,Buffer.concat([h,packet,want]));
            return file;
        });
        run(java,["-Xmx128m","-cp",cls,"com.gba2apk.game.LzWramProbe",...inputs]);
    }
    console.log("SWI11 ARM/Thumb: eight exact overlap outputs, R0/R1 "+(expectLz?"advance":"unchanged"));
    console.log("SWI14 ARM/Thumb: six legal payloads, "+(expectRle?"HLE padding and advanced R0/R1":"four omitted HLE paddings and unchanged R0/R1"));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}

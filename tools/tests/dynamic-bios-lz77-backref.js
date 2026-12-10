"use strict";

// Real encoded SWI12 from ARM and Thumb with a RAM-resident packet.
// The backreference oracle is derived from mGBA's pinned HLE source:
// https://github.com/mgba-emu/mgba/blob/3a5e34be33dc7f8f707e5bc9db69e8a430046f21/src/gba/bios.c#L628-L697
// This does not run mGBA or assert physical BIOS parity.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=process.env.GBA_LZ_BACKREF_ROOT||path.resolve(__dirname,"../..");
const expectReference=process.argv.includes("--expect-halfword-reference");
const DST=0x06003002;
const sequence=Buffer.from(Array.from({length:4096},(_,i)=>(13*i+(i>>>8)+73)&255));
const vectors=[
    {tag:"distance-one",literal:Buffer.from([0xad]),dist:1,n:5,
        stock:[0xad,0xad,0xad,0xad,0xad,0xad],reference:[0xad,0x12,0x12,0x56,0x56,0x9a]},
    {tag:"distance-one-odd",literal:Buffer.from([0x7b,0xe4]),dist:1,n:3,
        stock:[0x7b,0xe4,0xe4,0xe4],reference:[0x7b,0xe4,0xe4,0x56]},
    {tag:"distance-two-overlap",literal:Buffer.from([0xa5,0x7c]),dist:2,n:6,
        stock:[0xa5,0x7c,0xa5,0x7c,0xa5,0x7c,0xa5,0x7c]},
    {tag:"distance-three-overlap",literal:Buffer.from([0xa5,0x7c,0x91]),dist:3,n:7,
        stock:[0xa5,0x7c,0x91,0xa5,0x7c,0x91,0xa5,0x7c,0x91,0xa5]},
    {tag:"full-window",literal:sequence,dist:4096,n:5,
        stock:[...sequence,...sequence.subarray(0,4)]}
];
function makeVector(v){
    const n=v.literal.length+v.n, header=Buffer.alloc(4);
    header.writeUInt32LE(0x10+n*256);
    const packets=[header];
    for(let i=0;i<=v.literal.length;i+=8){
        const literals=v.literal.subarray(i,i+8),ref=literals.length<8,
            packet=Buffer.alloc(1+literals.length+(ref?2:0));
        literals.copy(packet,1);
        if(ref){
            packet[0]=0x80>>>literals.length;
            packet.writeUInt16BE((v.n-3)*4096+v.dist-1,1+literals.length);
        }
        packets.push(packet);
    }
    const packed=Buffer.concat(packets);
    // Distinct previous bytes make an uncommitted halfword observable.
    const before=Buffer.alloc(((n+1)&~1)+4,0x6e);
    before.set([0x12,0x34,0x56,0x78,0x9a,0xbc],2);
    const want=Buffer.from(before), exact=Buffer.from(v.reference??v.stock);
    assert.equal(exact.length,n&~1);
    assert.equal(v.stock.length,exact.length);
    want.set(expectReference?exact:Buffer.from(v.stock),2);
    return {header:n,packed,before,want};
}
function fixture(thumb,src){
    const rom=Buffer.alloc(0x400,0xff);
    const word=(p,v)=>rom.writeUInt32LE(v>>>0,p), half=(p,v)=>rom.writeUInt16LE(v,p);
    word(0,0xea00002e);rom[0xb2]=0x96;
    if(thumb){
        word(0xc0,0xe59f6000);word(0xc4,0xe12fff16);word(0xc8,0x0800015b);
        [0x4805,0x4905,0x2255,0x23a6,0xdf12,0x271b,0xdf03,0xe7fe]
            .forEach((ins,i)=>half(0x15a+2*i,ins));
        word(0x170,src);word(0x174,DST);
    }else{
        [0xe59f0018,0xe59f1018,0xe3a02055,0xe3a030a6,0xef120000,0xe3a0701b,0xef030000,0xeafffffe,src,DST]
            .forEach((ins,i)=>word(0xc0+4*i,ins));
    }
    return rom;
}
function run(bin,args){
    const r=spawnSync(bin,args,{cwd:root,encoding:"utf8",maxBuffer:4*1024*1024});
    if(r.error)throw r.error;
    assert.equal(r.status,0,r.stdout+r.stderr);
    return r.stdout;
}
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const sources=dir=>fs.readdirSync(dir).filter(n=>n.endsWith(".java")).map(n=>path.join(dir,n));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-lz-backref-"));
try{
    for(const thumb of [false,true]){
        const dir=path.join(tmp,thumb?"thumb":"arm"),gen=path.join(dir,"gen"),cls=path.join(dir,"classes"),
            cart=path.join(dir,"input.gba"),probe=path.join(dir,"LzBackrefProbe.java"), src=thumb?0x03001240:0x02002480;
        fs.mkdirSync(cls,{recursive:true});fs.writeFileSync(cart,fixture(thumb,src));
        run(process.execPath,["tools/recompiler.js",cart,"96","--profile","tools/profile-empty.json","--java-dir",gen,"--no-cartridge"]);
        fs.unlinkSync(cart);
        fs.writeFileSync(probe,`
package com.gba2apk.game;
import java.io.*;
public final class LzBackrefProbe {
  static void eq(int actual,int expected,String label){
    if(actual!=expected)throw new AssertionError(label+": "+Integer.toHexString(actual)+" != "+Integer.toHexString(expected));
  }
  public static void main(String[] args)throws Exception{
    for(String name:args){
      if(!Program.NO_CARTRIDGE)throw new AssertionError("no-ROM policy");
      Game g=new Game(new byte[0]); int src=${src},dst=${DST};
      try(DataInputStream v=new DataInputStream(new FileInputStream(name))){
        int n=v.readInt(),packed=v.readInt(),out=v.readInt();
        for(int i=0;i<packed;i++)g.wb(src+i,v.readUnsignedByte());
        for(int i=0;i<out;i+=2){int a=v.readUnsignedByte();g.wh(dst-2+i,a|v.readUnsignedByte()<<8);}
        g.stepLogicFrame(256);
        for(int i=0;i<out;i++)eq(g.rb(dst-2+i),v.readUnsignedByte(),name+" byte "+i);
        eq(g.R[0],src+packed,name+" consumed source");
        eq(g.R[1],dst+n,name+" logical output");
        eq(g.R[2],0x55,"R2 current project contract");eq(g.R[3],0xa6,"R3 current project contract");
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
            const f=makeVector(v), h=Buffer.alloc(12),file=path.join(dir,v.tag+".bin");
            h.writeInt32BE(f.header,0);h.writeInt32BE(f.packed.length,4);h.writeInt32BE(f.before.length,8);
            fs.writeFileSync(file,Buffer.concat([h,f.packed,f.before,f.want]));
            return file;
        });
        run(java,["-Xmx128m","-cp",cls,"com.gba2apk.game.LzBackrefProbe",...inputs]);
    }
    console.log(expectReference?"SWI12 ARM/Thumb: all ten backreferences match the committed-halfword HLE model":
        "SWI12 ARM/Thumb: six HLE-compatible cases (distances 2, 3, 4096); four recorded distance-1 visibility differences");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}

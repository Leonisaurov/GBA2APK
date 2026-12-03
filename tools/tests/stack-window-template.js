"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {execFileSync}=require("node:child_process"),{prepare}=require("../window-layout");
const R=0x08000000,root=path.resolve(__dirname,"../.."),run=process.argv.includes("--jvm"),
    tmp=fs.mkdtempSync(path.join(process.env.TMPDIR||os.tmpdir(),"stack-window-"));
const bin=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin"):"",
    java=bin?path.join(bin,"java"):"java",javac=bin?path.join(bin,"javac"):"javac";
try{
execFileSync(process.execPath,[path.join(__dirname,"window-layout.js"),tmp],{stdio:"inherit"});
const probe=path.join(tmp,"Probe.java");
if(run)fs.writeFileSync(probe,`
package com.gba2apk.game;
final class Probe {
  public static void main(String[] args){
    int[] v=new int[args.length];for(int i=0;i<v.length;i++)v[i]=Integer.parseInt(args[i]);
    for(int mode:new int[]{0,0x85,v[2]}){
      Game g=new Game(new byte[0]);if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
      int sp=g.R[13],width=v[3]+(mode==0?0:mode==v[2]?v[5]:v[4]);
      g.R[14]=v[6]|1;g.wb(v[1],mode);g.ww(v[0]+8,0x5a1577bb);g.stepFrame(700000);
      int expected=(v[7]&0x00ffffff)|(width<<24);
      if(g.R[15]!=v[6]+2||g.R[7]!=0x77||g.R[13]!=sp||g.rw(v[0])!=expected||
         g.rw(v[0]+4)!=v[8]||g.rw(v[0]+8)!=0x5a1577bb)throw new AssertionError("bad window width, untouched fields or return");
      System.out.println("PASS original stack copy, width branch, linked adder and detached return (mode "+mode+")");
    }
  }
}
`);
for(const id of [0,1]){
    const b=fs.readFileSync(path.join(tmp,"window-layout-"+id+".gba")),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p),
        seq=(p,...v)=>v.forEach((s,i)=>h(p+2*i,s)),
        bl=(p,to)=>{const d=to-p-4;seq(p,0xf000|((d>>12)&2047),0xf800|((d>>1)&2047));},
        br=(p,to,op,mask)=>h(p,op|(((to-p-4)>>1)&mask)),
        lit=(p,r,a,v)=>{h(p,0x4800|(r<<8)|((a-((p+4)&~3))/4));w(a,v);},
        f=0x2ec0+id*0x40,source=0x3030+id*0x38,adder=0xa00+0x40*id,
        dest=0x02006800+id*0x800,state=0x03002800+id*0x80,offset=5+id,
        width=4+id,delta0=3+id,delta1=7-id,sentinel=120+id,ret=f+132,
        lower=((small(1+id))|(small(3+id)<<8)|(small(4+id)<<16)|(width<<24)),
        upper=3|((12-id)<<8)|((180+id*64)<<16);
    function small(x){return x&255;}
    seq(f,0xb570,0xb082,0x1c04);lit(f+6,0,f+56,R+source);
    seq(f+8,0x6841,0x6800,0x9000,0x9101,0x261b+id);
    lit(f+18,0,f+60,state);seq(f+20,0x7800|(offset<<6),0x0600,0x1600,0x2800);
    br(f+28,f+86,0xd000,255);h(f+30,0x2800|sentinel);br(f+32,f+68,0xd000,255);
    seq(f+34,0x9a00,0x0e11,0x3100|delta0,0x0609);lit(f+42,0,f+64,0x00ffffff);
    seq(f+44,0x4010,0x4308,0x9000,0x2625+id);br(f+52,f+86,0xe000,2047);
    seq(f+68,0x9a00,0x0e11,0x3100|delta1,0x0609);lit(f+76,0,f+116,0x00ffffff);
    seq(f+78,0x4010,0x4308,0x9000,0x262c+id,0x4668);bl(f+88,adder);
    seq(f+92,0xb002,0xbc70,0xbc01,0x4700);seq(ret,0x2777,0xe7fe);
    w(source,lower);w(source+4,upper);w(source+8,0x1377fedc);
    const typed=x=>prepare(x).sites;
    const normal=typed(b);
    assert.match(normal.get(R+f+8),/readProvedCartWord\(R\[0\]\+4,/);
    assert.match(normal.get(R+f+10),/readProvedCartWord\(R\[0\]\+0,/);
    assert.equal(normal.has(R+f+12),false);
    const adjacent=Buffer.from(b);adjacent.writeUInt32LE(0xffffffff,source+8);
    assert.equal(typed(adjacent).get(R+f+10),normal.get(R+f+10));
    for(const mutate of [
        x=>x.writeUInt16LE(0x6801,f+8),x=>x.writeUInt16LE(0xb081,f+2),x=>x.writeUInt16LE(0x9102,f+14),
        x=>x.writeUInt16LE(0xd01a,f+28),x=>x.writeUInt16LE(0xe00d,f+52),x=>x.writeUInt16LE(0x1c28,f+86),
        x=>x.writeUInt16LE(0x4770,f+88),x=>x.writeUInt32LE(0xffff,f+64),x=>x.writeUInt32LE(0xf0ffffff,f+116),
        x=>x.writeUInt8(29,source+1),x=>x.writeUInt16LE(1020,source+6),
        x=>x.writeUInt32LE(R+source+8,f+56),x=>x.writeUInt32LE(0x04000000,f+60)
    ]){const bad=Buffer.from(b);mutate(bad);assert.equal(typed(bad).has(R+f+10),false);}
    if(!run)continue;
    // The fixture's pre-existing independently recognized adder is a
    // synthetic engine. Complete its reachable path so it copies the
    // precise SP record into the engine arena and returns normally.
    seq(adder+24,0x4642,0x6810,0x6853,0x6008,0x604b,0x2000);
    br(adder+36,adder+0x140,0xe000,2047);
    assert.ok(typed(b).has(R+f+10));
    w(0x208,R+f+1);w(0x20c,R+ret+1);
    const rom=path.join(tmp,"stack-"+id+".gba"),out=path.join(tmp,"g"+id),classes=path.join(tmp,"c"+id);
    fs.writeFileSync(rom,b);
    execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),rom,"120","--java-dir",out,"--profile",path.join(root,"tools/profile-empty.json"),"--no-cartridge"],{stdio:"inherit"});
    fs.unlinkSync(rom);
    const list=p=>fs.readdirSync(p).filter(f=>f.endsWith(".java")).map(f=>path.join(p,f)),
        args=["-d",classes,...list(out),...list(path.join(root,"java/src/com/gba2apk/game")),probe];
    try{execFileSync(javac,["--release","8",...args],{stdio:"inherit"});}
    catch(e){if(e.code!=="ENOENT")throw e;execFileSync(java,["-Xmx500m","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",...args],{stdio:"inherit"});}
    execFileSync(java,["-cp",classes,"com.gba2apk.game.Probe",...[dest,state+offset,sentinel,width,delta0,delta1,R+ret,lower,upper].map(String)],{stdio:"inherit"});
}
console.log("PASS two relocated stack-window templates, 26 structural rejects, adjacent word not granted");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}

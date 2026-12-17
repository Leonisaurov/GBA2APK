"use strict";
// Cold Thumb register-offset word, byte, unsigned halfword and signed transfers.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process");
assert.equal(process.argv.length,3,"usage: node detached-thumb-register-transfer-stock.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]), repo=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-thumb-transfer-reg-"));
const ROM=0x08000000,SINK=0x02004000,MARK=0x6acc9875,ROW=24;
const operations=[
  ["str",4],["strh",2],["strb",1],["ldsb",1],["ldr",4],["ldrh",2],["ldrb",1],["ldsh",2],
];
const initial=0x813cf287,neighbor=0x56af743b,source=0x96a5cc71;
function build(file,mutant){
  const cart=Buffer.alloc(0x20000),rows=[],stride=0xb0;
  const w=(p,n)=>cart.writeUInt32LE(n>>>0,p),h=(p,n)=>cart.writeUInt16LE(n,p);
  const branch=(p,d)=>w(p,0xea000000|(((d-p-8)>>2)&0xffffff));
  const load=(p,r,d)=>w(p,0xe59f0000|(r<<12)|(d-p-8));
  branch(0,0xc0);cart[0xb2]=0x96;w(0xc0,0xe321f0df);branch(0xc4,0x200);
  for(const phase of [0,2])for(const bank of [0x02010000,0x03006000])
  for(const lane of [0,1,2,3])for(const [op] of operations.entries())
  for(const rd of [0,1,2]){
    const i=rows.length,p=0x200+i*stride,t=p+0x58+phase,q=p+0x60,pool=p+0x2c;
    const flags=[0xb0000000,0x40000000,0xf0000000][rd];
    const modify=mutant&&phase===2&&bank===0x03006000&&lane===1&&op===0&&rd===1;
    const actual=modify?2:op,[name,width]=operations[actual];
    const index=[0xfffffefb,0x17,0xfffef000][rd];
    const base=(bank+lane-index)>>>0;
    const regs=[base,index,source];
    const after=Array.from({length:4},(_,k)=>(initial>>>(8*k))&255);
    const aligned=lane&~(width-1), data=regs[rd];
    if(name.startsWith("ld")){
      let value;
      if(name==="ldsb"||(name==="ldsh"&&(lane&1))) value=(after[lane]<<24)>>24;
      else if(name==="ldsh") value=((after[lane]+256*after[lane+1])<<16)>>16;
      else if(width===1) value=after[lane];
      else if(width===2) value=lane%2===0?after[lane]+256*after[lane+1]:after[lane]+after[lane-1]*0x1000000;
      else value=after.reduce((n,b,k)=>n+b*256**((k-lane+4)%4),0);
      regs[rd]=value>>>0;
    }else{
      for(let k=0;k<width;k++)after[aligned+k]=(data>>>(8*k))&255;
    }
    rows.push({want:[...regs,after.reduce((n,b,k)=>n+b*256**k,0),neighbor,flags],
      label:[phase,bank.toString(16),lane,op,rd].join("/"),mutate:modify});
    [[0,base],[1,index],[2,source],[3,bank],[4,initial],[5,neighbor],[8,flags],[6,ROM+t+1],
      [9,SINK+ROW*i],[12,ROM+q]].forEach(([r,n],k)=>{load(p+4*k,r,pool+4*k);w(pool+4*k,n);});
    branch(p+0x28,p+0x90);
    [0xe5834000,0xe5835004,0xe128f008,0xe12fff16].forEach((n,k)=>w(p+0x90+4*k,n));
    h(t,0x5000|(actual<<9)|(1<<6)|rd);h(t+2,0x4760);
    [0xe5890000,0xe5891004,0xe5892008,0xe5934000,0xe589400c,0xe5935004,0xe5895010,
      0xe10f8000,0xe208820f,0xe5898014].forEach((n,k)=>w(q+4*k,n));
    branch(q+40,p+stride);
  }
  const tail=0x200+stride*rows.length,end=tail+12;
  load(tail,0,end+4);load(tail+4,7,end+8);w(tail+8,0xe5870000);
  w(end+4,MARK);w(end+8,SINK+ROW*rows.length);branch(end,end);
  fs.writeFileSync(file,cart);
  return {rows,done:ROM+end};
}
const native=String.raw`
import ctypes,runpy,struct,sys
from pathlib import Path
stock=ctypes.CDLL(sys.argv[2])
assert ctypes.c_char_p.in_dll(stock,"gitCommit").value==b"26b7884bc25a5933960f3cdcd98bac1ae14d42e2", "stock mGBA source pin"
snapshot=runpy.run_path(sys.argv[1])["snapshot"]
state=snapshot(Path(sys.argv[2]),Path(sys.argv[3]).read_bytes())
count=int(sys.argv[4]);marker=struct.pack("<I",int(sys.argv[5]))
pos=state.find(marker,0x1000)
assert pos>=count*24 and state.find(marker,pos+1)==-1
for i in range(count):
    print(" ".join(f"{v:08x}" for v in struct.unpack_from("<6I",state,pos-count*24+i*24)))
`;
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const j=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const parse=s=>s.trim().split("\n").map(r=>r.split(" ").map(v=>Number.parseInt(v,16)));
function trial(mutant){
  const cwd=fs.mkdtempSync(path.join(dir,"trial-")),cart=path.join(cwd,"fixture.gba");
  const gen=path.join(cwd,"gen"),classes=path.join(cwd,"classes"),probe=path.join(cwd,"Probe.java");
  const {rows,done}=build(cart,mutant),run=(bin,args)=>execFileSync(bin,args,{cwd,encoding:"utf8",timeout:120000});
  const stock=parse(run("python3",["-c",native,path.join(repo,"tools/tests/dma-writeonly-openbus-oracle.py"),oracle,cart,rows.length,MARK]));
  run(process.execPath,[path.join(repo,"tools/recompiler.js"),cart,"4096","--java-dir",gen,"--no-cartridge","--audit",
    path.join(cwd,"audit.json"),"--profile",path.join(repo,"tools/profile-empty.json")]);
  const audit=JSON.parse(fs.readFileSync(path.join(cwd,"audit.json"),"utf8"));
  assert.equal(audit.budgetReached,false);assert.equal(audit.coverage.missingRoutes.routes,0);
  fs.unlinkSync(cart);
  fs.writeFileSync(probe,`
package com.gba2apk.game;
final class Probe {
  public static void main(String[] argv){
    if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge required");
    Game g=new Game(new byte[0]);
    g.stepFrame(600000);
    if(g.R[15]!=${done}||(g.CPSR&32)!=0||g.rw(${SINK+ROW*rows.length})!=${MARK})
      throw new AssertionError("terminal ARM loop not reached");
    for(int i=0;i<${rows.length};i++){
      int p=${SINK}+${ROW}*i;
      for(int k=0;k<6;k++)System.out.printf(k==5?"%08x%n":"%08x ",g.rw(p+4*k));
    }
  }
}
`);
  run(j,["-Xmx380m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
    "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(repo,"java/src/com/gba2apk/game")),probe]);
  const output=parse(run(j,["-Xmx96m","-cp",classes,"com.gba2apk.game.Probe"]));
  assert.equal(stock.length,rows.length);assert.equal(output.length,rows.length);
  for(let i=0;i<rows.length;i++){
    const {want,label}=rows[i];
    assert.deepEqual(stock[i],want,"stock "+label);
    assert.deepEqual(output[i],want,"detached "+label);
  }
  return {rows,stock};
}
try{
  const base=trial(false),other=trial(true);
  assert.equal(other.rows.filter(r=>r.mutate).length,1);
  for(let i=0;i<other.rows.length;i++){
    if(other.rows[i].mutate){
      assert.equal(base.stock[i][3],0x17,"STR aligns down and replaces the complete word");
      assert.equal(other.stock[i][3],0x813c1787,"STRB writes only the addressed byte");
      for(const k of [0,1,2,4,5])assert.equal(other.stock[i][k],base.stock[i][k]);
    }else assert.deepEqual(other.stock[i],base.stock[i],"mutation leaked at "+i);
  }
  console.log("PASS 384 cold Thumb register-offset transfer cases, 2304 words per engine; pinned mGBA = detached Java = byte-lane model; isolated store-width mutation");
}finally{fs.rmSync(dir,{recursive:true,force:true});}

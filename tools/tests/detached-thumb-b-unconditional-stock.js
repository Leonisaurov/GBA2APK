"use strict";
// Author-generated cold Thumb-1 B (11100 imm11), independent from conditional
// B and split BL. Observe the target's architectural PC and untouched NZCV/LR.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process");
assert.equal(process.argv.length,3,"usage: node detached-thumb-b-unconditional-stock.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]),repo=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-thumb-b-stock-"));
const ROM=0x08000000,SINK=0x02004000,MARK=0x174cab3d,ROW=12,LINK=0x02fedc01;
// Encoded -4 is a self-loop; -8 provides a backward continuation instead.
const shifts=[-2048,-1026,-8,0,2,1022,1024,2046];
function build(file,mutant){
  const cart=Buffer.alloc(0x40100),rows=[],stride=0x1120;
  const w=(p,n)=>cart.writeUInt32LE(n>>>0,p),h=(p,n)=>cart.writeUInt16LE(n,p);
  const branch=(p,d)=>w(p,0xea000000|(((d-p-8)>>2)&0xffffff));
  const load=(p,r,d)=>w(p,0xe59f0000|(r<<12)|(d-p-8));
  const armEntry=0x200;branch(0,0xc0);cart[0xb2]=0x96;
  w(0xc0,0xe321f0df);branch(0xc4,armEntry);
  for(const phase of [0,2])for(const flags of [0x60000000,0x90000000])for(const displacement of shifts){
    const i=rows.length,p=armEntry+i*stride,t=p+0x880+phase,q=p+0x38,pool=p+0x70;
    const dst=t+4+displacement;
    const changed=phase===2&&flags===0x90000000&&displacement===1024;
    const encoded=(mutant&&changed)?displacement+8:displacement;
    const effective=mutant&&changed?dst+8:dst;
    rows.push({label:[phase,flags.toString(16),displacement].join("/"),
      want:[ROM+effective+4,flags,LINK],changed});
    [[4,flags],[6,ROM+t+1],[7,SINK+ROW*i],[12,ROM+q],[14,LINK]].forEach(([r,n],k)=>{
      load(p+4*k,r,pool+4*k);w(pool+4*k,n);
    });
    w(p+20,0xe128f004);w(p+24,0xe12fff16); // MSR CPSR_f,r4; BX r6
    h(t,0xe000|((encoded/2)&0x7ff));
    const landing=d=>{h(d,0x4678);h(d+2,0x4760)}; // MOV r0,pc; BX r12; do not set flags
    landing(dst);
    if(changed)landing(dst+8);
    w(q,0xe5870000);w(q+4,0xe10f4000);w(q+8,0xe204420f);w(q+12,0xe5874004);
    w(q+16,0xe587e008);branch(q+20,p+stride);
  }
  const tail=armEntry+stride*rows.length,end=tail+12;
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
assert pos>=count*12 and state.find(marker,pos+1)==-1
for i in range(count):
    print(" ".join(f"{v:08x}" for v in struct.unpack_from("<3I",state,pos-count*12+i*12)))
`;
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const j=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const parse=s=>s.trim().split("\n").map(r=>r.split(" ").map(v=>Number.parseInt(v,16)));
function trial(mutant){
  const cwd=fs.mkdtempSync(path.join(dir,"trial-")),cart=path.join(cwd,"fixture.gba");
  const gen=path.join(cwd,"gen"),classes=path.join(cwd,"classes"),probe=path.join(cwd,"Probe.java");
  const {rows,done}=build(cart,mutant),run=(bin,args)=>execFileSync(bin,args,{cwd,encoding:"utf8",timeout:120000});
  const stock=parse(run("python3",["-c",native,path.join(repo,"tools/tests/dma-writeonly-openbus-oracle.py"),oracle,cart,rows.length,MARK]));
  run(process.execPath,[path.join(repo,"tools/recompiler.js"),cart,"512","--java-dir",gen,"--no-cartridge","--audit",
    path.join(cwd,"audit.json"),"--profile",path.join(repo,"tools/profile-empty.json")]);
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
      for(int k=0;k<3;k++)System.out.printf(k==2?"%08x%n":"%08x ",g.rw(p+4*k));
    }
  }
}
`);
  run(j,["-Xmx380m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
    "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(repo,"java/src/com/gba2apk/game")),probe]);
  const output=parse(run(j,["-Xmx96m","-cp",classes,"com.gba2apk.game.Probe"]));
  assert.equal(stock.length,rows.length);assert.equal(output.length,rows.length);
  for(let i=0;i<rows.length;i++){
    assert.deepEqual(stock[i],rows[i].want,"stock "+rows[i].label);
    assert.deepEqual(output[i],rows[i].want,"detached "+rows[i].label);
  }
  return {rows,stock};
}
try {
  const base=trial(false),other=trial(true);
  assert.equal(other.rows.filter(r=>r.changed).length,1);
  for(let i=0;i<other.rows.length;i++){
    if(other.rows[i].changed){
      assert.equal(other.stock[i][0]-base.stock[i][0],8);
      assert.deepEqual(other.stock[i].slice(1),base.stock[i].slice(1));
    } else assert.deepEqual(other.stock[i],base.stock[i],"mutation leaked at "+i);
  }
  console.log("PASS 32 cold Thumb B imm11 cases, 96 words per engine, signed range and both halfword phases; alternate destination changes only one PC observation");
}finally{fs.rmSync(dir,{recursive:true,force:true});}

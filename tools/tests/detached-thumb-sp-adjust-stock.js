"use strict";
// Format 13 adjusts SP by an unsigned 7-bit immediate scaled by four;
// the direction bit is not part of the immediate. There is no memory access.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process");
assert.equal(process.argv.length,3,"usage: node detached-thumb-sp-adjust-stock.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]), repo=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-thumb-sp-adjust-"));
const ROM=0x08000000,SINK=0x02004000,MARK=0x66ecc144,ROW=12,GUARD=0x59bc2642;
const stockProbe=String.raw`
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
function build(file){
  const cart=Buffer.alloc(0x50100),rows=[],stride=0x80;
  const w=(p,n)=>cart.writeUInt32LE(n>>>0,p),h=(p,n)=>cart.writeUInt16LE(n,p);
  const branch=(p,d)=>w(p,0xea000000|(((d-p-8)>>2)&0xffffff));
  const load=(p,r,d)=>w(p,0xe59f0000|(r<<12)|(d-p-8));
  branch(0,0xc0);cart[0xb2]=0x96;w(0xc0,0xe321f0df);branch(0xc4,0x200);
  const bases=[0x00000004,0xfffffffc,0x02000000,0x0203fffc,0x03000000,0x03007ffc,0x80000000,0x7ffffffc];
  function emit(imm,subtract,alignment,mutant=false){
    const i=rows.length,p=0x200+i*stride,q=p+0x20,t=p+0x40+alignment,pool=p+0x58;
    const sp=bases[(imm+(alignment>>1)+Number(subtract)*3)&7],
      flags=(imm&15)*0x10000000, actualDirection=subtract!==mutant? -1:1;
    // Signed modelling is independent of the opcode; the result wraps modulo 2^32.
    const adjusted=Number(BigInt.asUintN(32,BigInt(sp)+BigInt(actualDirection*4*imm)));
    rows.push({want:[adjusted,GUARD,flags], label:[imm,subtract,alignment,mutant].join("/")});
    [[13,sp],[4,flags],[6,ROM+t+1],[9,SINK+ROW*i],[12,ROM+q],[7,GUARD]]
      .forEach(([reg,n],k)=>{load(p+4*k,reg,pool+4*k);w(pool+4*k,n);});
    w(p+24,0xe128f004);w(p+28,0xe12fff16); // MSR CPSR_f,r4; BX r6
    h(t,0xb000|((subtract!==mutant)?0x80:0)|imm);
    h(t+2,0x4760); // BX r12, without touching flags or SP.
    [0xe589d000,0xe5897004,0xe10f4000,0xe204420f,0xe5894008].forEach((n,k)=>w(q+4*k,n));
    branch(q+20,p+stride);
  }
  for(const alignment of [0,2])for(const subtract of [false,true])
    for(let i=0;i<128;i++)emit(i,subtract,alignment);
  const correct=127,mutant=rows.length;
  emit(127,false,0,true); // identical input to row 127; invert the direction bit only.
  const tail=0x200+stride*rows.length,end=tail+12;
  load(tail,0,end+4);load(tail+4,7,end+8);w(tail+8,0xe5870000);
  w(end+4,MARK);w(end+8,SINK+ROW*rows.length);branch(end,end);
  fs.writeFileSync(file,cart);
  return {rows,done:ROM+end,correct,mutant};
}
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const j=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const parse=s=>s.trim().split("\n").map(r=>r.split(" ").map(v=>Number.parseInt(v,16)));
try{
  const cart=path.join(dir,"fixture.gba"),gen=path.join(dir,"gen"),
    classes=path.join(dir,"classes"),probe=path.join(dir,"Probe.java");
  const {rows,done,correct,mutant}=build(cart),run=(bin,args)=>
    execFileSync(bin,args,{cwd:dir,encoding:"utf8",timeout:120000});
  const stock=parse(run("python3",["-c",stockProbe,path.join(repo,"tools/tests/dma-writeonly-openbus-oracle.py"),oracle,cart,rows.length,MARK]));
  run(process.execPath,[path.join(repo,"tools/recompiler.js"),cart,"2500","--java-dir",gen,"--no-cartridge","--audit",
    path.join(dir,"audit.json"),"--profile",path.join(repo,"tools/profile-empty.json")]);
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
      int p=${SINK}+12*i;
      for(int k=0;k<3;k++)System.out.printf(k==2?"%08x%n":"%08x ",g.rw(p+4*k));
    }
  }
}
`);
  run(j,["-Xmx340m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
    "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(repo,"java/src/com/gba2apk/game")),probe]);
  const output=parse(run(j,["-Xmx96m","-cp",classes,"com.gba2apk.game.Probe"]));
  assert.equal(stock.length,rows.length);assert.equal(output.length,rows.length);
  for(let i=0;i<rows.length;i++){
    const {want,label}=rows[i];
    assert.deepEqual(stock[i],want,"stock "+label);
    assert.deepEqual(output[i],want,"detached "+label);
  }
  assert.notEqual(stock[correct][0],stock[mutant][0],"direction mutation invisible");
  assert.deepEqual(stock[correct].slice(1),stock[mutant].slice(1),"direction mutation perturbed flags or guard");
  console.log("PASS 512 cold Thumb SP adjust cases, 1536 base words per engine; pinned mGBA = detached Java = 32-bit arithmetic model; isolated direction inversion");
}finally{fs.rmSync(dir,{recursive:true,force:true});}

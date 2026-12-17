"use strict";
// Cold ARM register-offset halfword and signed-byte transfers. In particular,
// capture an aliased offset before a load overwrites it or writeback runs.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process");
assert.equal(process.argv.length,3,"usage: node detached-arm-halfword-register-stock.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]),repo=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-arm-half-reg-"));
const ROM=0x08000000,SINK=0x02004000,MARK=0x5d3ba8c7,ROW=16;
const init=0x813cf287,memory=[0x87,0xf2,0x3c,0x81],source=0x96a5cc71;
function build(file,mutant){
  const cart=Buffer.alloc(0x40100),rows=[],stride=0x80;
  const w=(p,n)=>cart.writeUInt32LE(n>>>0,p);
  const branch=(p,d)=>w(p,0xea000000|(((d-p-8)>>2)&0xffffff));
  const load=(p,r,d)=>w(p,0xe59f0000|(r<<12)|(d-p-8));
  const armEntry=0x200;branch(0,0xc0);cart[0xb2]=0x96;
  w(0xc0,0xe321f0df);branch(0xc4,armEntry);
  for(const bank of [0x02010000,0x03006000])for(const byte of [0,1,2,3])
  for(const op of ["strh","ldrh","ldrsb","ldrsh"])for(const inc of [false,true])
  for(const mode of [0,1,2])for(const taken of [false,true])
  for(const negative of [false,true])for(const alias of [false,true]){
    const i=rows.length,p=armEntry+i*stride,pool=p+0x60;
    const isLoad=op!=="strh",hint={strh:1,ldrh:1,ldrsb:2,ldrsh:3}[op];
    const disp=negative?-0x39:0x39,dir=inc?1:-1,pre=mode!==0,wb=mode===2;
    const sourceReg=alias?disp>>>0:source;
    const base=pre?bank+byte-dir*disp:bank+byte;
    const flags=taken?0x70000000:0x90000000;
    const actual=mutant&&bank===0x03006000&&byte===1&&op==="ldrsh"&&inc&&mode===2&&taken&&negative&&alias?"ldrh":op;
    const after=memory.slice();let out=sourceReg;
    if(taken){
      const at=byte&~1,word=memory[at]|memory[at+1]<<8,b=memory[byte];
      if(actual==="strh"){after[at]=sourceReg&255;after[at+1]=(sourceReg>>>8)&255;}
      if(actual==="ldrh")out=byte&1?(word>>>8)|(word<<24):word;
      if(actual==="ldrsb"||actual==="ldrsh"&&(byte&1))out=(b<<24)>>24;
      if(actual==="ldrsh"&&!(byte&1))out=(word<<16)>>16;
    }
    rows.push({label:[bank.toString(16),byte,op,inc,mode,taken,negative,alias].join("/"),changed:op!==actual,
      want:[taken&&(!pre||wb)?base+dir*disp:base,out>>>0,
      after.reduce((sum,b,k)=>sum+b*256**k,0),flags]});
    [[1,base],[2,sourceReg],[3,bank],[4,init],[7,SINK+ROW*i],[9,flags],[0,disp]].forEach(([r,n],k)=>{
      load(p+4*k,r,pool+4*k);w(pool+4*k,n);
    });
    w(p+28,0xe5834000);w(p+32,0xe128f009);
    w(p+36,(pre?1<<24:0)|(inc?1<<23:0)|(wb?1<<21:0)|(isLoad?1<<20:0)|
        (1<<16)|(2<<12)|0x90|((actual===op?hint:1)<<5)|(alias?2:0));
    w(p+40,0xe5934000);w(p+44,0xe10f9000);w(p+48,0xe209920f);
    [1,2,4,9].forEach((r,k)=>w(p+52+k*4,0xe5870000|(r<<12)|4*k));
    branch(p+68,p+stride);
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
assert pos>=count*16 and state.find(marker,pos+1)==-1
for i in range(count):
    print(" ".join(f"{v:08x}" for v in struct.unpack_from("<4I",state,pos-count*16+i*16)))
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
      for(int k=0;k<4;k++)System.out.printf(k==3?"%08x%n":"%08x ",g.rw(p+4*k));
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
      assert.notEqual(other.stock[i][1],base.stock[i][1],"signed-halfword mutation invisible");
      assert.equal(other.stock[i][0],base.stock[i][0]);
      assert.deepEqual(other.stock[i].slice(2),base.stock[i].slice(2));
    } else assert.deepEqual(other.stock[i],base.stock[i],"mutation leaked at "+i);
  }
  console.log("PASS 1536 cold ARM register-offset STRH/LDRH/LDRSB/LDRSH cases, 6144 words per engine; odd lanes, three indexing forms, two banks; isolated sign mutation");
}finally{fs.rmSync(dir,{recursive:true,force:true});}

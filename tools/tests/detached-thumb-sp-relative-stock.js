"use strict";
// Cold authored Thumb frame addressing: scaled SP adjust, ADD Rd,SP and
// SP-relative word access. Unlike PUSH/POP this never uses a register list.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process");
assert.equal(process.argv.length,3,"usage: node detached-thumb-sp-relative-stock.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]), repo=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-thumb-sp-relative-"));
const ROM=0x08000000,SINK=0x02004000,MARK=0x6acc9875,ROW=32;
const LEFT=0xa12bfb44,RIGHT=0x8174a099,OLD=0x9180a51f;
function build(file,mutant){
  const cart=Buffer.alloc(0x40100),rows=[],stride=0xe0;
  const w=(p,n)=>cart.writeUInt32LE(n>>>0,p),h=(p,n)=>cart.writeUInt16LE(n,p);
  const branch=(p,d)=>w(p,0xea000000|(((d-p-8)>>2)&0xffffff));
  const load=(p,r,d)=>w(p,0xe59f0000|(r<<12)|(d-p-8));
  branch(0,0xc0);cart[0xb2]=0x96;w(0xc0,0xe321f0df);branch(0xc4,0x200);
  for(const sp of [0x02007100,0x03006100])for(const phase of [0,2])
  for(const subtract of [false,true])for(const [change,index] of [[0,0],[1,1],[127,255]]){
    const i=rows.length,p=0x200+i*stride,t=p+0x42+phase,q=p+0x58,pool=p+0xa0;
    const spNext=sp+4*(subtract?-change:change),dataAddr=spNext+4*index;
    const input=0x75740403+i*0x070111,flags=(i&1)?0xa0000000:0x50000000;
    const mutate=mutant&&sp===0x03006100&&phase===2&&subtract&&index===255;
    const addrIndex=mutate?254:index;
    rows.push({want:[spNext+4*addrIndex,input,spNext,input,LEFT,RIGHT,flags,input],
      label:[sp.toString(16),t&3,subtract,change,index].join("/"),mutate});
    [[13,sp],[2,input],[3,dataAddr],[4,flags],[5,LEFT],[6,RIGHT],[7,OLD],[8,SINK+ROW*i],
      [9,ROM+q],[10,ROM+t+1]].forEach(([r,n],k)=>{load(p+4*k,r,pool+4*k);w(pool+4*k,n);});
    [0xe5035004,0xe5836004,0xe5837000,0xe128f004,0xe12fff1a].forEach((n,k)=>w(p+40+k*4,n));
    [0xb000|(subtract?128:0)|change,0xa800|addrIndex,0x9200|index,0x9900|index,0x4748].forEach((n,k)=>h(t+k*2,n));
    [0xe5880000,0xe5881004,0xe588d008,0xe5930000,0xe588000c,0xe5130004,0xe5880010,
      0xe5930004,0xe5880014,0xe10f0000,0xe200020f,0xe5880018,0xe588201c].forEach((n,k)=>w(q+k*4,n));
    branch(q+52,p+stride);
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
assert pos>=count*32 and state.find(marker,pos+1)==-1
for i in range(count):
    print(" ".join(f"{v:08x}" for v in struct.unpack_from("<8I",state,pos-count*32+i*32)))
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
      int p=${SINK}+32*i;
      for(int k=0;k<8;k++)System.out.printf(k==7?"%08x%n":"%08x ",g.rw(p+4*k));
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
      assert.equal(other.stock[i][0],base.stock[i][0]-4,"only ADD Rd,SP must change");
      assert.deepEqual(other.stock[i].slice(1),base.stock[i].slice(1));
    }
    else assert.deepEqual(other.stock[i],base.stock[i],"mutation leaked at "+i);
  }
  console.log("PASS 24 cold Thumb SP-relative frame cases, 192 words per engine; stock mGBA = detached Java = exact model; isolated address-only mutation");
}finally{fs.rmSync(dir,{recursive:true,force:true});}

"use strict";
// Cold A32 block transfers: base-register alias, writeback and address order.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process");
assert.equal(process.argv.length,3,"usage: node detached-arm-block-alias-stock.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]), repo=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-arm-block-alias-"));
const ROM=0x08000000,SINK=0x02004000,MARK=0x6acc9875,ROW=52;
const plans=[[0,1,2],[3,4,6],[1,3,5],[0,2,3]];
const patterns=[0x87b35612,0x1290a0ff,0x0134a7b9,0xf9672813,0x935e1137];
function build(file,mutant){
  const cart=Buffer.alloc(0x40100),rows=[],stride=0x110;
  const w=(p,n)=>cart.writeUInt32LE(n>>>0,p);
  const branch=(p,d)=>w(p,0xea000000|(((d-p-8)>>2)&0xffffff));
  const load=(p,r,d)=>w(p,0xe59f0000|(r<<12)|(d-p-8));
  branch(0,0xc0);cart[0xb2]=0x96;w(0xc0,0xe321f0df);branch(0xc4,0x200);
  for(const bank of [0x02012000,0x03005000])for(const lane of [0,3])
  for(const loadBit of [0,1])for(const up of [0,1])for(const pre of [0,1])
  for(const write of [0,1])for(const [order,list] of plans.entries()){
    const i=rows.length,p=0x200+i*stride,pool=p+0xc0;
    const flags=[0xa0000000,0x50000000,0xf0000000,0][order];
    const modify=mutant&&bank===0x03005000&&lane===3&&!loadBit&&!up&&pre&&write&&order===2;
    const wb=write^Number(modify),base=bank+lane;
    // Every address mode spells its first and final address independently
    // of register assignment. Normal EWRAM/IWRAM bus lanes align each word.
    const first=up?base+4*pre:base-4*(3-Number(!pre));
    const guard=(first&~3)-4, next=base+(up?12:-12),regs=[...Array(7)].map((_,j)=>0x13560090+j*0x01330507);
    regs[3]=base;
    const observed=regs.slice(),memory=patterns.slice();
    list.forEach((r,k)=>{
      if(loadBit)observed[r]=patterns[k+1];
      else memory[k+1]=wb&&r===3&&k!==0?next:regs[r];
    });
    if(wb&&(!loadBit||!list.includes(3)))observed[3]=next;
    const want=[...observed,...memory,flags];
    const stockWant=want.slice(), baseIndex=list.indexOf(3);
    const stockDisagreement=!loadBit&&wb&&baseIndex>0?8+baseIndex:-1;
    if(stockDisagreement>=0)stockWant[stockDisagreement]=base;
    rows.push({want,stockWant,stockDisagreement,label:[bank.toString(16),lane,loadBit,up,pre,write,order].join("/"),mutate:modify});
    const literals=[...regs.map((n,r)=>[r,n]),[7,guard],[9,SINK+ROW*i],[10,flags],...patterns.map(n=>[8,n])];
    let at=p,k=0;const emit=n=>{w(at,n);at+=4;};
    const literal=()=>{const [r,n]=literals[k];load(at,r,pool+4*k);w(pool+4*k,n);at+=4;k++;};
    for(let j=0;j<10;j++)literal();
    for(let j=0;j<5;j++){literal();emit(0xe5878000|4*j);}
    emit(0xe128f00a);
    const mask=list.reduce((bits,r)=>bits|(1<<r),0);
    emit(0xe8030000|(pre<<24)|(up<<23)|(wb<<21)|(loadBit<<20)|mask);
    for(let r=0;r<7;r++)emit(0xe5890000|(r<<12)|4*r);
    for(let j=0;j<5;j++){emit(0xe5978000|4*j);emit(0xe5898000|(28+4*j));}
    emit(0xe10fa000);emit(0xe20aa20f);emit(0xe589a030);
    branch(at,p+stride);
    assert(at<pool);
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
assert pos>=count*52 and state.find(marker,pos+1)==-1
for i in range(count):
    print(" ".join(f"{v:08x}" for v in struct.unpack_from("<13I",state,pos-count*52+i*52)))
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
      for(int k=0;k<13;k++)System.out.printf(k==12?"%08x%n":"%08x ",g.rw(p+4*k));
    }
  }
}
`);
  run(j,["-Xmx380m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
    "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(repo,"java/src/com/gba2apk/game")),probe]);
  const output=parse(run(j,["-Xmx96m","-cp",classes,"com.gba2apk.game.Probe"]));
  assert.equal(stock.length,rows.length);assert.equal(output.length,rows.length);
  for(let i=0;i<rows.length;i++){
    const {want,stockWant,label}=rows[i];
    assert.deepEqual(stock[i],stockWant,"stock "+label);
    assert.deepEqual(output[i],want,"detached "+label);
  }
  return {rows,stock,output};
}
try{
  const base=trial(false),other=trial(true);
  assert.equal(other.rows.filter(r=>r.mutate).length,1);
  assert.equal(base.rows.filter(r=>r.stockDisagreement>=0).length,32);
  assert.equal(other.rows.filter(r=>r.stockDisagreement>=0).length,31);
  for(let i=0;i<other.rows.length;i++){
    if(other.rows[i].mutate){
      assert.equal(base.output[i][9],0x03004ff7,"Java stores the writeback base after the first register");
      assert.equal(base.stock[i][9],0x03005003,"stock performs writeback after the memory stores");
      assert.equal(other.output[i][9],0x03005003,"W=0 stores the original base in Java too");
      assert.equal(base.stock[i][3],0x03004ff7,"stock commits writeback");
      assert.equal(other.stock[i][3],0x03005003,"W=0 leaves stock base unchanged");
      assert.deepEqual(other.output[i],other.stock[i],"isolated mutation reconciles the modeled lane");
      for(const k of [0,1,2,4,5,6,7,8,10,11,12])assert.equal(other.output[i][k],base.output[i][k]);
    }else {
      assert.deepEqual(other.stock[i],base.stock[i],"stock mutation leaked at "+i);
      assert.deepEqual(other.output[i],base.output[i],"Java mutation leaked at "+i);
    }
  }
  console.log("PASS 256 cold ARM block-transfer cases, 3328 words per engine; exact model, 32 explicitly fenced stock STM base lanes, isolated W-bit mutation");
}finally{fs.rmSync(dir,{recursive:true,force:true});}

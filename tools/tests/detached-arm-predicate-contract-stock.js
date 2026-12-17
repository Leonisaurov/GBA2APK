"use strict";
// Cold ARM predication as a gate for ALU flags and memory writeback.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process");
assert.equal(process.argv.length,3,"usage: node detached-arm-predicate-contract-stock.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]), repo=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-arm-predicate-contract-"));
const ROM=0x08000000,SINK=0x02004000,MARK=0x6acc9875,ROW=32;
// Enumerate the full public ARM condition truth table from the NZCV nibble.
function predicate(cond,f){
  const [n,z,c,v]=[8,4,2,1].map(x=>!!(f&x));
  return [z,!z,c,!c,n,!n,v,!v,c&&!z,!c||z,n===v,n!==v,!z&&n===v,z||n!==v,true][cond];
}
function build(file,mutant){
  const cart=Buffer.alloc(0x40100),rows=[],stride=0xd0;
  const w=(p,n)=>cart.writeUInt32LE(n>>>0,p);
  const branch=(p,d)=>w(p,0xea000000|(((d-p-8)>>2)&0xffffff));
  const load=(p,r,d)=>w(p,0xe59f0000|(r<<12)|(d-p-8));
  branch(0,0xc0);cart[0xb2]=0x96;w(0xc0,0xe321f0df);branch(0xc4,0x200);
  const addr=0x03004080,data=0x4681bf75,old=0x0274bb19,guard=0x8455d67a,alu=0x7fffffff;
  for(let cond=0;cond<15;cond++)for(let f=0;f<16;f++){
    const i=rows.length,p=0x200+i*stride,pool=p+0x90;
    const flags=(f<<28)>>>0,modify=mutant&&cond===0&&f===4,passes=predicate(cond,f);
    const memoryPasses=predicate(cond^Number(modify),f);
    rows.push({want:[passes?0x80000000:alu,passes?0x90000000:flags,memoryPasses?addr+4:addr,
      guard,memoryPasses?data:old,flags,data,addr],
      label:[cond,f].join("/"),mutate:modify});
    const literals=[[0,alu],[1,data],[2,addr],[3,flags],[4,guard],[5,old],[8,SINK+ROW*i],[9,addr]];
    let at=p,k=0;const emit=n=>{w(at,n);at+=4;};
    for(const [r,n] of literals){load(at,r,pool+4*k);w(pool+4*k++,n);at+=4;}
    [0xe5894000,0xe5895004,0xe128f003].forEach(emit);
    emit((cond<<28)|0x02900001); // ADDS r0,r0,#1
    [0xe10f6000,0xe206620f,0xe128f003].forEach(emit); // restore same seed before the STR
    emit(((cond^Number(modify))<<28)|0x05a21004); // STR r1,[r2,#4]!
    [0xe10f7000,0xe207720f,0xe5994000,0xe5995004,0xe5880000,0xe5886004,
      0xe5882008,0xe588400c,0xe5885010,0xe5887014,0xe5881018,0xe588901c].forEach(emit);
    assert(at<pool);branch(at,p+stride);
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
  return {rows,stock,output};
}
try{
  const base=trial(false),other=trial(true);
  assert.equal(other.rows.filter(r=>r.mutate).length,1);
  assert.equal(base.rows.length,240);
  for(let i=0;i<other.rows.length;i++){
    if(other.rows[i].mutate){
      assert.equal(base.stock[i][2],0x03004084);
      assert.equal(other.stock[i][2],0x03004080);
      assert.equal(base.stock[i][4],0x4681bf75);
      assert.equal(other.stock[i][4],0x0274bb19);
      for(const k of [0,1,3,5,6,7])assert.equal(other.stock[i][k],base.stock[i][k]);
    }else assert.deepEqual(other.stock[i],base.stock[i],"condition mutation leaked at "+i);
  }
  console.log("PASS 240 cold ARM condition cases, 1920 words per engine; pinned mGBA = ROM-free Java = independent NZCV model, one isolated EQ→NE mutation");
}finally{fs.rmSync(dir,{recursive:true,force:true});}

"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process");
assert.ok(process.argv.length===3,
  "usage: node detached-thumb-cmp-pc-phase.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]);
const repo=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-thumb-cmp-pc-"));
const ROM=0x08000000,SINK=0x02004000,MARK=0x6acc9875;
// High-register data comparisons sample PC+4 at the actual halfword,
// not PC+4 rounded down as in LDR literal/ADR. They do not write operands.
const cmp=(d,s)=>0x4500|((d&8)<<4)|(s<<3)|(d&7);
function build(file,rel,mutant){
  const cart=Buffer.alloc(0x40100),rows=[],stride=0xc0,base=0x200+rel;
  const w=(p,n)=>cart.writeUInt32LE(n>>>0,p),h=(p,n)=>cart.writeUInt16LE(n,p);
  const branch=(p,d)=>w(p,0xea000000|(((d-p-8)>>2)&0xffffff));
  const load=(p,r,d)=>w(p,0xe59f0000|(r<<12)|(d-p-8));
  branch(0,0xc0);cart[0xb2]=0x96;w(0xc0,0xe321f0df);branch(0xc4,base);
  const regs=[1,8,13,14];
  for(const phase of [0,2])for(const operand of regs)for(const reversed of [false,true])
  for(const delta of [-4,-2,0,2,4])for(const salt of [0,0xd0000000]){
    const i=rows.length,p=base+stride*i,pool=p+0x90,t=p+0x40+phase,q=p+0x60;
    const label=[phase,operand,reversed,delta,salt].join("/");
    const arch=ROM+t+4, value=arch+delta;
    // An actual fixture mutant simulates an incorrectly aligned baseline
    // for one equality test by substituting its other operand.
    const modify=mutant&&phase===2&&operand===13&&reversed&&delta===0&&salt===0;
    const tested=value-(modify?2:0);
    const a=reversed?tested:arch,b=reversed?arch:tested;
    const diff=(a-b)>>>0;
    const flags=(diff===0?0x40000000:0)+(diff>=0x80000000?0x80000000:0)+(a>=b?0x20000000:0);
    rows.push({want:[tested,arch+2,flags,flags&0x20000000?1:0,0x000000df],label,modify});
    [[operand,tested],[6,salt],[7,SINK+20*i],[4,ROM+t+1],[9,ROM+q]].forEach(([r,n],j)=>{
      load(p+4*j,r,pool+4*j);w(pool+4*j,n);
    });
    [0xe3a03000,0xe3a0a001,0xe128f006,0xe12fff14].forEach((ins,j)=>w(p+20+4*j,ins));
    [cmp(reversed?operand:15,reversed?15:operand),0x467a,0xd300,0x4653,0x4748].forEach((ins,j)=>h(t+2*j,ins));
    [0xe10f6000,0xe206620f,0xe5870000|(operand<<12),0xe5872004,0xe5876008,0xe587300c,0xe10f6000,0xe20660ff,0xe5876010]
      .forEach((ins,j)=>w(q+4*j,ins));
    branch(q+36,p+stride);
  }
  const tail=base+stride*rows.length,end=tail+12;
  load(tail,0,end+4);load(tail+4,7,end+8);w(tail+8,0xe5870000);
  w(end+4,MARK);w(end+8,SINK+20*rows.length);branch(end,end);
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
assert pos>=count*20 and state.find(marker,pos+1)==-1
for i in range(count):
    print(" ".join(f"{v:08x}" for v in struct.unpack_from("<5I",state,pos-count*20+i*20)))
`;
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const j=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const parse=s=>s.trim().split("\n").map(r=>r.split(" ").map(v=>Number.parseInt(v,16)));
function trial(rel,mutant){
  const cwd=fs.mkdtempSync(path.join(dir,"trial-")),cart=path.join(cwd,"fixture.gba");
  const gen=path.join(cwd,"gen"),classes=path.join(cwd,"classes"),probe=path.join(cwd,"Probe.java");
  const {rows,done}=build(cart,rel,mutant),run=(bin,args)=>execFileSync(bin,args,{cwd,encoding:"utf8",timeout:120000});
  const oracleRows=lib=>parse(run("python3",["-c",native,
    path.join(repo,"tools/tests/dma-writeonly-openbus-oracle.py"),lib,cart,rows.length,MARK]));
  const stock=oracleRows(oracle);
  run(process.execPath,[path.join(repo,"tools/recompiler.js"),cart,"1152","--java-dir",gen,"--no-cartridge","--audit",
    path.join(cwd,"audit.json"),"--profile",path.join(repo,"tools/profile-empty.json")]);
  fs.unlinkSync(cart);
  fs.writeFileSync(probe,`
package com.gba2apk.game;
final class Probe {
  public static void main(String[] argv){
    if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge required");
    Game g=new Game(new byte[0]);
    g.stepFrame(600000);
    if(g.R[15]!=${done}||(g.CPSR&32)!=0||g.rw(${SINK+20*rows.length})!=${MARK})
      throw new AssertionError("terminal ARM loop not reached");
    for(int i=0;i<${rows.length};i++){
      int p=${SINK}+20*i;
      System.out.printf("%08x %08x %08x %08x %08x%n",g.rw(p),g.rw(p+4),g.rw(p+8),g.rw(p+12),g.rw(p+16));
    }
  }
}
`);
  run(j,["-Xmx380m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
    "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(repo,"java/src/com/gba2apk/game")),probe]);
  const output=parse(run(j,["-Xmx96m","-cp",classes,"com.gba2apk.game.Probe"]));
  assert.equal(stock.length,rows.length);assert.equal(output.length,rows.length);
  for(const [i,{want,label}] of rows.entries()){
    assert.deepEqual(stock[i],want,"stock "+label);
    assert.deepEqual(output[i],want,"detached "+label);
  }
  const audit=JSON.parse(fs.readFileSync(path.join(cwd,"audit.json"),"utf8"));
  assert.equal(audit.budgetReached,false);
  assert.equal(audit.coverage.missingRoutes.routes,0);
  return {rows,stock};
}
try {
  for(const rel of [0,0x35c]){
    const {rows}=trial(rel,false);
    console.log("PASS "+rows.length+" high-register CMP PC vectors at "+rel.toString(16));
  }
  const base=trial(0x35c,false),other=trial(0x35c,true);
  assert.equal(other.rows.filter(r=>r.modify).length,1);
  for(const [i,row] of other.rows.entries()){
    if(row.modify){
      assert.equal(base.stock[i][2],0x60000000);
      assert.equal(other.stock[i][2],0x80000000);
    }else assert.deepEqual(other.stock[i],base.stock[i],"mutation leaked at "+i);
  }
  console.log("PASS 320 architectural vectors; independently assembled exact mGBA and Java, one mutation changes only its vector");
}finally{fs.rmSync(dir,{recursive:true,force:true});}

"use strict";
// Original Thumb carry chains, no game or
// captured profile. Both a saved NZCV nibble and conditional branches witness it.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process");
assert.ok(process.argv.length===3,
  "usage: node detached-thumb-carry-chain.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]);
const repo=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-thumb-carry-"));
const ROM=0x08000000,SINK=0x02004000,MARK=0x6a4d9875;
const cases=[];
const values=[0,1,0x7fffffff,0x80000000,0x80000001,0xffffffff];
for (const [op,base] of [["adc",0x4140],["sbc",0x4180]])
  for (const incoming of [0,1])
    for (const [i,x] of values.entries())
      for (const [j,y] of values.entries()){
        const alias=i===j;
        cases.push({op,word:base|(alias?0:8),x,y,incoming,
          flags:((i+j)%2?0x90000000:0x40000000)+(incoming?0x20000000:0)});
      }
const u=n=>BigInt.asUintN(32,n), si=n=>BigInt.asIntN(32,n);
function math(op,a,b,c){
  const s=BigInt(c),d=op==="adc"?a+b+s:a-b-(1n-s),n=u(d);
  const t=op==="adc"?si(a)+si(b)+s:si(a)-si(b)-(1n-s);
  return {n,c:op==="adc"?d>0xffffffffn:d>=0n,v:t!==si(n)};
}
function model({op,x,y,incoming},effective=op){
  const a=BigInt(x),b=BigInt(y);
  const head=math(effective,a,b,incoming);
  // Follow with ADC r2,r2,#0 on r2=0: the prior carry must survive
  // the instruction boundary and match the stored/branched witness.
  const flags=(head.n>=0x80000000n?0x80000000:0)+(head.n===0n?0x40000000:0)+
    (head.c?0x20000000:0)+(head.v?0x10000000:0);
  return [Number(head.n),y,head.c?1:0,flags,(head.c?1:0)+(head.v?2:0)];
}
function build(file,mutant){
  const cart=Buffer.alloc(0x40100),rows=[],stride=0xc0;
  const w=(p,n)=>cart.writeUInt32LE(n>>>0,p),h=(p,n)=>cart.writeUInt16LE(n,p);
  const branch=(p,d)=>w(p,0xea000000|(((d-p-8)>>2)&0xffffff));
  const load=(p,r,d)=>w(p,0xe59f0000|(r<<12)|(d-p-8));
  branch(0,0xc0);cart[0xb2]=0x96;w(0xc0,0xe321f0df);branch(0xc4,0x200);
  for(const phase of [0,2])for(const [k,entry] of cases.entries()){
    const {x,y,flags}=entry;
    const i=rows.length,p=0x200+stride*i,pool=p+0x9c,t=p+0x44+phase,q=p+0x64;
    const modify=mutant&&((phase===0&&k===1)||(phase===2&&k===2));
    const effective=modify?"sbc":entry.op;
    const instruction=modify?0x4188:entry.word;
    rows.push({want:model(entry,effective),label:phase+"/"+entry.op+"/"+k,mutate:modify});
    [[0,x],[1,y],[8,x],[6,flags],[7,SINK+20*i],[4,ROM+t+1],[9,ROM+q]].forEach(([r,n],j)=>{
      load(p+4*j,r,pool+4*j);w(pool+4*j,n);
    });
    [0xe3a02000,0xe3a03000,0xe3a0a001,0xe3a0b002,0xe128f006,0xe12fff14].forEach((ins,j)=>w(p+28+4*j,ins));
    [instruction,0xd300,0x4653,0xd700,0x445b,0x4748].forEach((ins,j)=>h(t+2*j,ins));
    // BCC skips MOV r3,r10; BVC skips high ADD r3,r11. MOV/ADD here do not change NZCV.
    // BX returns without altering CPSR; ARM ADC (no S) copies carried C
    // into an independent result while preserving the original flags.
    [0xe10f6000,0xe206620f,0xe5870000,0xe5871004,0xe2a22000,0xe5872008,0xe587600c,0xe5873010]
      .forEach((ins,j)=>w(q+4*j,ins));
    branch(q+32,p+stride);
  }
  const tail=0x200+stride*rows.length,end=tail+12;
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
function trial(mutant){
  const cwd=fs.mkdtempSync(path.join(dir,"trial-")),cart=path.join(cwd,"fixture.gba");
  const gen=path.join(cwd,"gen"),classes=path.join(cwd,"classes"),probe=path.join(cwd,"Probe.java");
  const {rows,done}=build(cart,mutant),run=(bin,args)=>execFileSync(bin,args,{cwd,encoding:"utf8",timeout:120000});
  const oracleRows=lib=>parse(run("python3",["-c",native,
    path.join(repo,"tools/tests/dma-writeonly-openbus-oracle.py"),lib,cart,rows.length,MARK]));
  const stock=oracleRows(oracle);
  run(process.execPath,[path.join(repo,"tools/recompiler.js"),cart,"3200","--java-dir",gen,"--no-cartridge","--audit",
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
  for(let i=0;i<rows.length;i++){
    const {want,label}=rows[i];
    assert.deepEqual(stock[i],want,"stock "+label);
    assert.deepEqual(output[i],want,"detached "+label);
  }
  return {rows,stock};
}
try{
  const base=trial(false),other=trial(true);
  assert.equal(other.rows.filter(r=>r.mutate).length,2);
  for(let i=0;i<other.rows.length;i++){
    if(other.rows[i].mutate)assert.notDeepEqual(other.stock[i],base.stock[i],"mutation invisible at "+i);
    else assert.deepEqual(other.stock[i],base.stock[i],"mutation leaked at "+i);
  }
  console.log(`PASS ${base.rows.length} cold Thumb ADC/SBC carry-chain cases, Java/stock/model exact (${base.rows.length*5} observations) and two precise mutants`);
}finally{fs.rmSync(dir,{recursive:true,force:true});}

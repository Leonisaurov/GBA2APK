"use strict";
// Cold Thumb-1 ADD/SUB format 2 and 3, including both source aliases.
// NZCV is observed both directly and through Thumb conditional consumers.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process");
assert.equal(process.argv.length,3,"usage: node detached-thumb-add-sub-stock.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]);
const repo=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-thumb-add-sub-"));
const ROM=0x08000000,SINK=0x02004000,MARK=0x6acc9875;
const cases=[
  [0,0,0xd0000000],[0,1,0x90000000],[1,0xffffffff,0x60000000],
  [0x80000000,0x80000000,0x20000000],[0x7fffffff,1,0x40000000],
  [0x7fffffff,0xffffffff,0x30000000],[0xffffffff,0x7fffffff,0],
  [0xf0f000ff,0x0f0f00ff,0x10000000],[0x80000001,0x7fffffff,0xb0000000],
];
const ops=[];
for (const sub of [false,true]) {
  const base=0x1800+(sub?0x200:0);
  for(const rd of [0,1,2]) ops.push({name:`reg-${sub}-${rd}`,code:base+64,rd,sub});
  for(const imm of [0,1,7]) ops.push({name:`imm3-${sub}-${imm}`,code:base+0x400+64*imm,rd:0,sub,imm});
  for(const imm of [0,1,255]) ops.push({name:`imm8-${sub}-${imm}`,code:(sub?0x3800:0x3000)+imm,rd:0,sub,imm});
}
const u=n=>BigInt.asUintN(32,n), si=n=>BigInt.asIntN(32,n);
function model(op,x,y){
  const a=BigInt(x),b=BigInt(op.imm??y);
  const raw=op.sub?a-b:a+b, n=u(raw);
  const c=op.sub?raw>=0n:raw>0xffffffffn;
  const signed=op.sub?si(a)-si(b):si(a)+si(b);
  const v=signed!==si(n);
  const flags=(n>=0x80000000n?0x80000000:0)+(n===0n?0x40000000:0)+
    (c?0x20000000:0)+(v?0x10000000:0);
  const regs=[x,y,0x357ba993]; regs[op.rd]=Number(n);
  return [...regs,flags,(c?1:0)+(v?2:0)];
}
function build(file,mutant){
  const cart=Buffer.alloc(0x40100),rows=[],stride=0xc0;
  const w=(p,n)=>cart.writeUInt32LE(n>>>0,p),h=(p,n)=>cart.writeUInt16LE(n,p);
  const branch=(p,d)=>w(p,0xea000000|(((d-p-8)>>2)&0xffffff));
  const load=(p,r,d)=>w(p,0xe59f0000|(r<<12)|(d-p-8));
  branch(0,0xc0);cart[0xb2]=0x96;w(0xc0,0xe321f0df);branch(0xc4,0x200);
  for(const phase of [0,2])for(const op of ops)
  for(const [k,[x,y,flags]] of cases.entries()){
    const i=rows.length,p=0x200+stride*i,pool=p+0xa0,t=p+0x50+phase,q=p+0x70;
    const modify=mutant&&phase===2&&op.name==="imm3-false-7"&&k===4;
    const effective=modify?{...op,imm:0,code:op.code-7*64}:op;
    rows.push({want:model(effective,x,y),label:phase+"/"+op.name+"/"+k,mutate:modify});
    [[0,x],[1,y],[2,0x357ba993],[6,flags],[7,SINK+20*i],[4,ROM+t+1],[9,ROM+q]].forEach(([r,n],j)=>{
      load(p+4*j,r,pool+4*j);w(pool+4*j,n);
    });
    [0xe3a03000,0xe3a0a001,0xe3a0b002,0xe128f006,0xe12fff14].forEach((ins,j)=>w(p+28+4*j,ins));
    [effective.code+effective.rd,0xd300,0x4653,0xd700,0x445b,0x4748].forEach((ins,j)=>h(t+2*j,ins));
    // BCC skips MOV r3,r10; BVC skips high ADD r3,r11. MOV/ADD here do not change NZCV.
    // The ordinary Thumb BX r9 returns to ARM without altering the witness.
    [0xe10f6000,0xe206620f,0xe5870000,0xe5871004,0xe5872008,0xe587600c,0xe5873010]
      .forEach((ins,j)=>w(q+4*j,ins));
    branch(q+28,p+stride);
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
  run(process.execPath,[path.join(repo,"tools/recompiler.js"),cart,"3000","--java-dir",gen,"--no-cartridge","--audit",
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
  assert.equal(other.rows.filter(r=>r.mutate).length,1);
  for(let i=0;i<other.rows.length;i++){
    if(other.rows[i].mutate){
      assert.deepEqual(base.stock[i],[0x80000006,1,0x357ba993,0x90000000,2]);
      assert.deepEqual(other.stock[i],[0x7fffffff,1,0x357ba993,0,0]);
    }else assert.deepEqual(other.stock[i],base.stock[i],"mutation leaked at "+i);
  }
  console.log(`PASS ${base.rows.length} cold Thumb ADD/SUB cases at both halfword alignments; stock, detached Java and independent BigInt agree; isolated immediate mutation`);

}finally{fs.rmSync(dir,{recursive:true,force:true});}

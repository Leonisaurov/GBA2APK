"use strict";
// Original Thumb shifts and rotations, no game or
// captured profile. Both a saved NZCV nibble and conditional branches witness it.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process");
assert.ok(process.argv.length===3,
  "usage: node detached-thumb-shift-flags.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]);
const repo=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-thumb-shifts-"));
const ROM=0x08000000,SINK=0x02004000,MARK=0x6a9d4875;
const cases=[];
const nzv=0x10000000;
for(const [index,count] of [0,1,16,30,31,32,33,63,64,127,128,255,256,257,0xffffff20].entries()) {
  const x=index%3===0?0x80000001:index%3===1?0x3c7a55a1:0;
  const flags=(index%2?0xa0000000:0x40000000)|(index%3?nzv:0);
  for(const [op,word] of [["lsl",0x4088],["lsr",0x40c8],["asr",0x4108],["ror",0x41c8]])
    cases.push({op,word,x,y:count,flags,byRegister:true});
}
for(const x of [0x80000020,0x00ff0000,0x100,1])
  for(const [op,word] of [["lsl",0x4080],["lsr",0x40c0],["asr",0x4100],["ror",0x41c0]])
    cases.push({op,word,x,y:x,flags:0x20000000,byRegister:true});
for(const [op,cls] of [["lsl",0],["lsr",0x0800],["asr",0x1000]])
  for(const count of [0,1,15,31])for(const x of [0x80000001,0x3ffffffd,0])
    cases.push({op,word:cls|(count<<6)|8,x,y:x,flags:count<=1?0x30000000:0x50000000,
      byRegister:false,count});
const u=n=>BigInt.asUintN(32,n), si=n=>BigInt.asIntN(32,n);
function model({op,x,y,flags,byRegister,count},effective=op){
  let n=BigInt(x),c=!!(flags&0x20000000),v=!!(flags&nzv);
  let shift=BigInt(byRegister?y&255:count||((op==="lsl")?0:32));
  if(shift){
    if(effective==="lsl"){
      c=shift<=32n&&((n>>(32n-shift))&1n)!==0n;
      n=u(n<<shift);
    }else if(effective==="lsr"){
      c=shift<=32n&&((n>>(shift-1n))&1n)!==0n;
      n=n>>shift;
    }else if(effective==="asr"){
      c=((si(n)>>(shift-1n))&1n)!==0n;
      n=u(si(n)>>shift);
    }else{
      const rot=shift%32n;
      n=u((n>>rot)|(n<<(32n-rot)));
      c=!!(n>>31n);
    }
  }
  const f=(n>=0x80000000n?0x80000000:0)+(n===0n?0x40000000:0)+(c?0x20000000:0)+(v?nzv:0);
  return [Number(n),y,x,f,(c?1:0)+(v?2:0)];
}
function build(file,mutant){
  const cart=Buffer.alloc(0x40100),rows=[],stride=0xc0;
  const w=(p,n)=>cart.writeUInt32LE(n>>>0,p),h=(p,n)=>cart.writeUInt16LE(n,p);
  const branch=(p,d)=>w(p,0xea000000|(((d-p-8)>>2)&0xffffff));
  const load=(p,r,d)=>w(p,0xe59f0000|(r<<12)|(d-p-8));
  branch(0,0xc0);cart[0xb2]=0x96;w(0xc0,0xe321f0df);branch(0xc4,0x200);
  for(const phase of [0,2])for(const [k,entry] of cases.entries()){
    const {x,y,flags}=entry;
    const i=rows.length,p=0x200+stride*i,pool=p+0x90,t=p+0x40+phase,q=p+0x60;
    const modify=mutant&&((phase===0&&k===4)||(phase===2&&k===5));
    const effective=modify?"ror":entry.op;
    const instruction=modify?0x41c8:entry.word;
    rows.push({want:model(entry,effective),label:phase+"/"+entry.op+"/"+k,mutate:modify});
    [[0,x],[1,y],[8,x],[6,flags],[7,SINK+20*i],[4,ROM+t+1],[9,ROM+q]].forEach(([r,n],j)=>{
      load(p+4*j,r,pool+4*j);w(pool+4*j,n);
    });
    [0xe3a03000,0xe3a0a001,0xe3a0b002,0xe128f006,0xe12fff14].forEach((ins,j)=>w(p+28+4*j,ins));
    [instruction,0xd300,0x4653,0xd700,0x445b,0x4748].forEach((ins,j)=>h(t+2*j,ins));
    // BCC skips MOV r3,r10; BVC skips high ADD r3,r11. MOV/ADD here do not change NZCV.
    // The ordinary Thumb BX r9 returns to ARM without altering the witness.
    [0xe10f6000,0xe206620f,0xe5870000,0xe5871004,0xe5878008,0xe587600c,0xe5873010]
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
  run(process.execPath,[path.join(repo,"tools/recompiler.js"),cart,"2304","--java-dir",gen,"--no-cartridge","--audit",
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
  console.log(`PASS ${base.rows.length} cold Thumb shift cases, Java/stock/model exact (${base.rows.length*5} observations) and two precise mutants`);
}finally{fs.rmSync(dir,{recursive:true,force:true});}

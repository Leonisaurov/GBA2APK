"use strict";
// Cold ARM LDM/STM^ without PC/writeback, with distinct FIQ/IRQ vs User/System banks.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process");
assert.equal(process.argv.length,3,"usage: node detached-arm-multiple-user-bank-stock.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]), repo=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-arm-multiple-user-bank-"));
const ROM=0x08000000,SINK=0x02004000,MARK=0x6acc9875,ROW=76;
// Shared low registers and distinct User/System / IRQ / FIQ banks.
const REGS=[2,8,10,13,14],USR=[0x28ac61d7,0xfa72486c,0x9348ab5d,0x03007100,0x78d452a0],
      PRIV=[0xfe209bc4,0x72a93e14,0xc05fb6a7,0x03006100,0x08de9028],
      RAM=[0x47a051c2,0x8f62409a,0x6732d80c,0x03005100,0x0863ab05],MASK=REGS.reduce((m,r)=>m|1<<r,0);
function build(file,mutant){
  const cart=Buffer.alloc(0x40100),rows=[],stride=0x180;
  const w=(p,n)=>cart.writeUInt32LE(n>>>0,p);
  const branch=(p,d)=>w(p,0xea000000|(((d-p-8)>>2)&0xffffff));
  const load=(p,r,d)=>w(p,0xe59f0000|(r<<12)|(d-p-8));
  branch(0,0xc0);cart[0xb2]=0x96;w(0xc0,0xe321f0df);branch(0xc4,0x200);
  for(const region of [0x02002000,0x03002000])for(const fiq of [0,1])
  for(const read of [0,1])for(const pre of [0,1])for(const up of [0,1])for(const passes of [0,1]){
    const i=rows.length,p=0x200+i*stride,pool=p+0x110;
    const modify=mutant&&region===0x03002000&&fiq&&read&&pre&&!up&&passes;
    const user=!modify,mode=fiq?0xd1:0xd2,base=region+(up?(pre?-4:0):(pre?20:16));
    const isPriv=k=>k>=3||fiq&&k>=1,pLive=REGS.map((_,k)=>isPriv(k)?PRIV[k]:USR[k]);
    const ramOut=read||!passes?RAM:user?USR:pLive;
    const activeOut=pLive.map((v,k)=>read&&passes&&(!user||!isPriv(k))?RAM[k]:v);
    const userOut=USR.map((v,k)=>read&&passes&&(user||!isPriv(k))?RAM[k]:v);
    const f=0xa0000000+passes*0x40000000;
    rows.push({want:[...ramOut,...activeOut,...userOut,base,f+mode,0x2598c1f0,0xec73410d],
      label:[region.toString(16),fiq,read,pre,up,passes].join("/"),mutate:modify});
    let q=p,k=0;
    const emit=n=>{w(q,n);q+=4;};
    const literal=(reg,n)=>{load(q,reg,pool+4*k);w(pool+4*k++,n);q+=4;};
    const save=(r,ix)=>emit(0xe5870000|(r<<12)|4*ix);
    REGS.forEach((r,n)=>literal(r,USR[n]));
    emit(0xe321f000|mode);
    REGS.forEach((r,n)=>{if(isPriv(n))literal(r,PRIV[n]);});
    literal(3,region);literal(4,base);literal(7,SINK+ROW*i);
    [0x2598c1f0,...RAM,0xec73410d].forEach((v,n)=>{literal(0,v);emit(n===0?0xe5030004:0xe5830000|4*(n-1));});
    literal(0,f);emit(0xe128f000); // MSR CPSR_f
    emit(0x08040000|(pre<<24)|(up<<23)|(Number(user)<<22)|(read<<20)|MASK);
    REGS.forEach((r,n)=>save(r,5+n));
    save(4,15);emit(0xe10f0000);save(0,16);
    for(let n=0;n<5;n++){emit(0xe5930000|4*n);save(0,n);}
    emit(0xe5130004);save(0,17);emit(0xe5930014);save(0,18);
    emit(0xe321f0df);
    REGS.forEach((r,n)=>save(r,10+n));
    assert(q<pool&&pool+4*k<=p+stride);branch(q,p+stride);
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
assert pos>=count*76 and state.find(marker,pos+1)==-1
for i in range(count):
    print(" ".join(f"{v:08x}" for v in struct.unpack_from("<19I",state,pos-count*76+i*76)))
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
      int p=${SINK}+76*i;
      for(int k=0;k<19;k++)System.out.printf(k==18?"%08x%n":"%08x ",g.rw(p+4*k));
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
    if(other.rows[i].mutate)assert.notDeepEqual(other.stock[i],base.stock[i],"mutation invisible at "+i);
    else assert.deepEqual(other.stock[i],base.stock[i],"mutation leaked at "+i);
  }
  console.log("PASS 64 cold ARM LDM/STM^ user-bank transfers, 1216 words per engine; stock mGBA = detached Java = register bank model; isolated S-bit mutation");
}finally{fs.rmSync(dir,{recursive:true,force:true});}

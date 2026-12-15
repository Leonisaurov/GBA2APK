"use strict";
// Cold ARM P=0 W=1 (unprivileged T forms) vs ordinary post-index.
// Observe guest RAM and active bank, not the physical nTRANS pin.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process");
assert.equal(process.argv.length,3,"usage: node detached-arm-user-transfer-stock.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]), repo=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-arm-user-transfer-"));
const ROM=0x08000000,SINK=0x02004000,MARK=0x6acc9875,ROW=32;
const SYS_SP=0x03007200,SYS_LR=0x785dc399,OLD=0x9180a51f,IN=0xfa40ca03,LEFT=0xa12bfb44,RIGHT=0x8174a099;
function build(file,mutant){
  const cart=Buffer.alloc(0x40100),rows=[],stride=0x100;
  const w=(p,n)=>cart.writeUInt32LE(n>>>0,p);
  const branch=(p,d)=>w(p,0xea000000|(((d-p-8)>>2)&0xffffff));
  const load=(p,r,d)=>w(p,0xe59f0000|(r<<12)|(d-p-8));
  branch(0,0xc0);cart[0xb2]=0x96;w(0xc0,0xe321f0df);branch(0xc4,0x200);
  for(const fiq of [0,1])for(const t of [0,1])for(const read of [0,1])
  for(const byte of [0,1])for(const up of [0,1])for(const passes of [0,1]){
    const i=rows.length,p=0x200+i*stride,pool=p+0xb0,region=fiq?0x03002000:0x02002000,lane=byte?1:2;
    const modify=mutant&&fiq&&t&&!read&&byte&&!up&&!passes,cond=modify?14:0;
    const access=cond===14||passes,sp=region+lane,after=access?sp+(up?0x134:-0x134):sp;
    const f=0xa0000000+passes*0x40000000,mode=fiq?0xd1:0xdf;
    const bytes=Buffer.alloc(4);bytes.writeUInt32LE(OLD);
    let data=IN;
    if(access) {
      if(read)data=byte?bytes[lane]:Buffer.from(Array.from({length:4},(_,k)=>bytes[(lane+k)&3])).readUInt32LE();
      else if(byte)bytes[lane]=IN&255;
      else bytes.writeUInt32LE(IN);
    }
    rows.push({want:[after,data,f+mode,bytes.readUInt32LE(),LEFT,RIGHT,fiq?SYS_SP:after,fiq?SYS_LR:data],
      label:[fiq,t,read,byte,up,passes].join("/"),mutate:modify});
    let q=p,k=0;
    const emit=n=>{w(q,n);q+=4;};
    const literal=(reg,n)=>{load(q,reg,pool+4*k);w(pool+4*k++,n);q+=4;};
    literal(13,SYS_SP);literal(14,SYS_LR);
    emit(0xe321f000|mode); // MSR CPSR_c, current FIQ/System with CPU IRQ masked
    [[13,sp],[14,IN],[3,region],[4,f],[5,OLD],[6,LEFT],[8,RIGHT],[7,SINK+ROW*i]]
      .forEach(([reg,n])=>literal(reg,n));
    [0xe5835000,0xe5036004,0xe5838004,0xe128f004].forEach(emit);
    const ins=(cond<<28)|0x040de134|(up<<23)|(byte<<22)|(t<<21)|(read<<20);
    emit(ins);
    [0xe10f4000,0xe5935000,0xe5136004,0xe5938004,
      0xe587d000,0xe587e004,0xe5874008,0xe587500c,0xe5876010,0xe5878014,
      0xe321f0df,0xe587d018,0xe587e01c].forEach(emit);
    assert(q<pool);branch(q,p+stride);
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
    if(other.rows[i].mutate)assert.notDeepEqual(other.stock[i],base.stock[i],"mutation invisible at "+i);
    else assert.deepEqual(other.stock[i],base.stock[i],"mutation leaked at "+i);
  }
  console.log("PASS 64 cold ARM post-index ordinary/T transfers, 512 words per engine; stock mGBA = detached Java = exact bank/lane model; isolated STRBT predicate mutation");
}finally{fs.rmSync(dir,{recursive:true,force:true});}

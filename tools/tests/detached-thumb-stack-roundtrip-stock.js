"use strict";
// Cold authored Thumb PUSH/POP with sparse register lists and optional LR.
// This tests state/order with aligned SP, not timings or POP PC discovery.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process");
assert.equal(process.argv.length,3,"usage: node detached-thumb-stack-roundtrip-stock.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]), repo=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-thumb-stack-roundtrip-"));
const ROM=0x08000000,SINK=0x02004000,MARK=0x6acc9875,WORDS=23,ROW=4*WORDS;
const plans=[
  [[],true,[5]],[[0,2,7],false,[1,3,6]],[[1,4,7],true,[0,2,5,6]],
  [[0],false,[7]],[[0,1,2,3,4,5,6,7],false,[0,1,2,3,4,5,6,7]],
];
const mask=rs=>rs.reduce((word,reg)=>word|(1<<reg),0);
function build(file,mutant){
  const cart=Buffer.alloc(0x40100),rows=[],stride=0x300;
  const w=(p,n)=>cart.writeUInt32LE(n>>>0,p),h=(p,n)=>cart.writeUInt16LE(n,p);
  const branch=(p,d)=>w(p,0xea000000|(((d-p-8)>>2)&0xffffff));
  branch(0,0xc0);cart[0xb2]=0x96;w(0xc0,0xe321f0df);branch(0xc4,0x200);
  for(const sp of [0x02007100,0x03006700])for(const phase of [0,2])
  for(const [plan,[pushed,withLR,originalPop]] of plans.entries()){
    const i=rows.length,p=0x200+i*stride,t=p+0xd0+phase,q=p+0x100;
    let cur=p,pool=p+0x240;
    const emit=n=>{w(cur,n);cur+=4;};
    const literal=(r,n)=>{emit(0xe59f0000|(r<<12)|(pool-cur-8));w(pool,n);pool+=4;};
    const reg=Array.from({length:8},(_,j)=>0x63100010+i*0x11100+j*0x10103);
    const lr=0x73942340+i,flags=(i&1)?0x90000000:0x60000000;
    const sentinel=Array.from({length:12},(_,j)=>0xd0354000+i*0x3011+j*0x102);
    const mutate=mutant&&sp===0x03006700&&phase===2&&plan===2;
    const popped=mutate?[0,2,5,7]:originalPop;
    const words=pushed.map(r=>reg[r]);
    if(withLR)words.push(lr);
    const memory=sentinel.slice(),result=Array(8).fill(0);
    const start=10-words.length;
    assert.equal(words.length,popped.length);
    words.forEach((value,j)=>{memory[start+j]=value;result[popped[j]]=value;});
    rows.push({want:[...result,sp,lr,flags,...memory],label:[sp.toString(16),phase,plan].join("/"),mutate});
    literal(8,sp-40);
    sentinel.forEach((value,j)=>{literal(12,value);emit(0xe588c000|4*j);});
    literal(13,sp);literal(14,lr);literal(9,ROM+q);emit(0xe3a0a000);
    literal(11,SINK+ROW*i);literal(12,flags);emit(0xe128f00c);
    reg.forEach((value,j)=>literal(j,value));
    literal(12,ROM+t+1);emit(0xe12fff1c);
    assert(cur<t);
    h(t,0xb400|(withLR?256:0)|mask(pushed));
    for(let j=0;j<8;j++)h(t+2+2*j,0x4650|j);  // MOV r<low>,r10, flags unchanged
    h(t+18,0xbc00|mask(popped));h(t+20,0x4748); // BX r9, not the stacked LR
    cur=q;
    for(let j=0;j<8;j++)emit(0xe58b0000|(j<<12)|4*j);
    emit(0xe58bd020);emit(0xe58be024);
    emit(0xe10f0000);emit(0xe200020f);emit(0xe58b0028);
    for(let j=0;j<12;j++){emit(0xe5980000|4*j);emit(0xe58b0000|4*(11+j));}
    assert(cur<pool&&pool<=p+stride);
    branch(cur,p+stride);
  }
  const tail=0x200+stride*rows.length,end=tail+12;
  w(tail,0xe59f0008);w(tail+4,0xe59f7008);w(tail+8,0xe5870000);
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
assert pos>=count*92 and state.find(marker,pos+1)==-1
for i in range(count):
    print(" ".join(f"{v:08x}" for v in struct.unpack_from("<23I",state,pos-count*92+i*92)))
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
      int p=${SINK}+92*i;
      for(int k=0;k<23;k++)System.out.printf(k==22?"%08x%n":"%08x ",g.rw(p+4*k));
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
  console.log("PASS 20 cold Thumb PUSH/POP lists, 460 words per engine; stock mGBA = detached Java = exact stack oracle; one isolated POP mask mutation");
}finally{fs.rmSync(dir,{recursive:true,force:true});}

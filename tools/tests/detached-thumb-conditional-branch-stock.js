"use strict";
// Cold Thumb conditional B: all fourteen predicates, with signed displacement extremes.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process");
assert.equal(process.argv.length,3,"usage: node detached-thumb-conditional-branch-stock.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]), repo=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-thumb-conditional-branch-"));
const ROM=0x08000000,SINK=0x02004000,MARK=0x6acc9875,ROW=12;
function condition(cc,f){
  const n=!!(f&8),z=!!(f&4),c=!!(f&2),v=!!(f&1);
  return [z,!z,c,!c,n,!n,v,!v,c&&!z,!c||z,n===v,n!==v,!z&&n===v,z||n!==v][cc];
}
function build(file,mutant){
  const cart=Buffer.alloc(0x50100),rows=[],stride=0x280;
  const w=(p,n)=>cart.writeUInt32LE(n>>>0,p),h=(p,n)=>cart.writeUInt16LE(n,p);
  const branch=(p,d)=>w(p,0xea000000|(((d-p-8)>>2)&0xffffff));
  const load=(p,r,d)=>w(p,0xe59f0000|(r<<12)|(d-p-8));
  branch(0,0xc0);cart[0xb2]=0x96;w(0xc0,0xe321f0df);branch(0xc4,0x200);
  for(let cc=0;cc<14;cc++)for(let f=0;f<16;f++)for(const delta of [-256,254]){
    const i=rows.length,p=0x200+i*stride,t=p+0x168+(f&1)*2,q=p+0x30,pool=p+0x48;
    const flags=f*0x10000000;
    const modify=mutant&&cc===12&&f===0&&delta===254;
    const predicate=modify?cc^1:cc, taken=condition(predicate,f), dest=t+4+delta;
    rows.push({want:[taken?0x5a:0x39,0x69a81be2,flags],
      label:[cc,f,delta].join("/"),mutate:modify});
    [[7,0x69a81be2],[4,flags],[6,ROM+t+1],[9,SINK+ROW*i],[12,ROM+q]]
      .forEach(([reg,n],k)=>{load(p+4*k,reg,pool+4*k);w(pool+4*k,n);});
    w(p+20,0xe128f004);w(p+24,0xe12fff16); // MSR CPSR_f,r4; BX r6
    h(t,0xd000|(predicate<<8)|((delta>>1)&255));
    // LDR (literal) and BX are flag-neutral; the two disjoint paths
    // load distinct ordinary values and cannot accidentally mask the branch.
    for(const [at,value] of [[t+2,0x39],[dest,0x5a]]){
      h(at,0x4800|Number((at&2)!==0)); // LDR r0; pool is aligned and after BX
      h(at+2,0x4760);               // BX r12
      w((at+7)&~3,value);
    }
    [0xe5890000,0xe5897004,0xe10f4000,0xe204420f,0xe5894008].forEach((n,k)=>w(q+4*k,n));
    branch(q+20,p+stride);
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
assert pos>=count*12 and state.find(marker,pos+1)==-1
for i in range(count):
    print(" ".join(f"{v:08x}" for v in struct.unpack_from("<3I",state,pos-count*12+i*12)))
`;
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const j=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const parse=s=>s.trim().split("\n").map(r=>r.split(" ").map(v=>Number.parseInt(v,16)));
function trial(mutant){
  const cwd=fs.mkdtempSync(path.join(dir,"trial-")),cart=path.join(cwd,"fixture.gba");
  const gen=path.join(cwd,"gen"),classes=path.join(cwd,"classes"),probe=path.join(cwd,"Probe.java");
  const {rows,done}=build(cart,mutant),run=(bin,args)=>execFileSync(bin,args,{cwd,encoding:"utf8",timeout:120000});
  const stock=parse(run("python3",["-c",native,path.join(repo,"tools/tests/dma-writeonly-openbus-oracle.py"),oracle,cart,rows.length,MARK]));
  run(process.execPath,[path.join(repo,"tools/recompiler.js"),cart,"2200","--java-dir",gen,"--no-cartridge","--audit",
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
      int p=${SINK}+12*i;
      for(int k=0;k<3;k++)System.out.printf(k==2?"%08x%n":"%08x ",g.rw(p+4*k));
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
      assert.notEqual(other.stock[i][0],base.stock[i][0],"inverted predicate invisible");
      assert.equal(other.stock[i][1],base.stock[i][1]);
      assert.equal(other.stock[i][2],base.stock[i][2]);
    }else assert.deepEqual(other.stock[i],base.stock[i],"mutation leaked at "+i);
  }
  console.log("PASS 448 cold Thumb B<cond> cases, 1344 words per engine; pinned mGBA = detached Java = predicate/displacement model; isolated condition inversion");
}finally{fs.rmSync(dir,{recursive:true,force:true});}

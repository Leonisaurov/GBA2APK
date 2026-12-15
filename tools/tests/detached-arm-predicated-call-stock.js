"use strict";
// Cold authored conditional ARM BL with a real BX lr return. The link
// register and skipped callee are witnessed independently of timing.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process");
assert.equal(process.argv.length,3,"usage: node detached-arm-predicated-call-stock.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]), repo=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-arm-predicated-call-"));
const ROM=0x08000000,SINK=0x02004000,MARK=0x6acc9875,KEEP=0xa6bc0912,OLDLR=0xdfce7891;
function holds(cond,bits){
  const [n,z,c,v]=[8,4,2,1].map(bit=>!!(bits&bit));
  return [z,!z,c,!c,n,!n,v,!v,c&&!z,!c||z,n===v,n!==v,!z&&n===v,z||n!==v,true,false][cond];
}
function build(file,mutant){
  const cart=Buffer.alloc(0x40100),rows=[],stride=0x100;
  const w=(p,n)=>cart.writeUInt32LE(n>>>0,p);
  const branch=(p,d)=>w(p,0xea000000|(((d-p-8)>>2)&0xffffff));
  const load=(p,r,d)=>w(p,0xe59f0000|(r<<12)|(d-p-8));
  branch(0,0xc0);cart[0xb2]=0x96;w(0xc0,0xe321f0df);branch(0xc4,0x250);
  for(const back of [false,true])for(let cond=0;cond<16;cond++)
  for(const bits of [0x0,0x5,0xa,0xf]){
    const i=rows.length,b=0x200+i*stride,p=b+0x50,q=b+(back?0x20:0xd0),pool=b+0xb0;
    const modify=mutant&&back&&cond===0&&bits===5,c=modify?1:cond,expected=holds(c,bits);
    const flags=bits*0x10000000,link=ROM+p+28;
    rows.push({want:[expected?link:KEEP,expected?0x85:0x23,expected?link:OLDLR,flags],
      label:[back,cond,bits].join("/"),mutate:modify});
    [[0,KEEP],[4,flags],[7,SINK+16*i],[14,OLDLR]].forEach(([r,n],k)=>{
      load(p+4*k,r,pool+4*k);w(pool+4*k,n);
    });
    w(p+16,0xe3a01023);w(p+20,0xe128f004); // MOV r1,#0x23; MSR CPSR_f,r4
    const target=(q-(p+24)-8)>>2;
    w(p+24,(c<<28)|0x0b000000|(target&0xffffff));
    // Continuation: preserve the actual LR, including on a skipped BL.
    [0xe10f4000,0xe204420f,0xe5870000,0xe5871004,0xe587e008,0xe587400c].forEach((n,k)=>w(p+28+4*k,n));
    branch(p+52,p+stride);
    // The conditional callee observes the very LR value it uses to return.
    [0xe1a0000e,0xe3a01085,0xe12fff1e].forEach((n,k)=>w(q+4*k,n));
  }
  const tail=0x250+stride*rows.length,end=tail+12;
  load(tail,0,end+4);load(tail+4,7,end+8);w(tail+8,0xe5870000);
  w(end+4,MARK);w(end+8,SINK+16*rows.length);branch(end,end);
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
assert pos>=count*16 and state.find(marker,pos+1)==-1
for i in range(count):
    print(" ".join(f"{v:08x}" for v in struct.unpack_from("<4I",state,pos-count*16+i*16)))
`;
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const j=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const parse=s=>s.trim().split("\n").map(r=>r.split(" ").map(v=>Number.parseInt(v,16)));
function trial(mutant){
  const cwd=fs.mkdtempSync(path.join(dir,"trial-")),cart=path.join(cwd,"fixture.gba");
  const gen=path.join(cwd,"gen"),classes=path.join(cwd,"classes"),probe=path.join(cwd,"Probe.java");
  const {rows,done}=build(cart,mutant),run=(bin,args)=>execFileSync(bin,args,{cwd,encoding:"utf8",timeout:120000});
  const stock=parse(run("python3",["-c",native,path.join(repo,"tools/tests/dma-writeonly-openbus-oracle.py"),oracle,cart,rows.length,MARK]));
  run(process.execPath,[path.join(repo,"tools/recompiler.js"),cart,"1024","--java-dir",gen,"--no-cartridge","--audit",
    path.join(cwd,"audit.json"),"--profile",path.join(repo,"tools/profile-empty.json")]);
  fs.unlinkSync(cart);
  fs.writeFileSync(probe,`
package com.gba2apk.game;
final class Probe {
  public static void main(String[] argv){
    if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge required");
    Game g=new Game(new byte[0]);
    g.stepFrame(600000);
    if(g.R[15]!=${done}||(g.CPSR&32)!=0||g.rw(${SINK+16*rows.length})!=${MARK})
      throw new AssertionError("terminal ARM loop not reached");
    for(int i=0;i<${rows.length};i++){
      int p=${SINK}+16*i;
      System.out.printf("%08x %08x %08x %08x%n",g.rw(p),g.rw(p+4),g.rw(p+8),g.rw(p+12));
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
  console.log("PASS 128 cold ARM conditional BL/BX-LR cases, 512 words per engine; stock mGBA = detached Java = exact model; isolated condition mutation");
}finally{fs.rmSync(dir,{recursive:true,force:true});}

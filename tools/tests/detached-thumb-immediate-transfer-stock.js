"use strict";
// Cold Thumb immediate word, byte and halfword memory addressing.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process");
assert.equal(process.argv.length,3,"usage: node detached-thumb-immediate-transfer-stock.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]), repo=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-thumb-transfer-imm-"));
const ROM=0x08000000,SINK=0x02004000,MARK=0x6acc9875,ROW=20;
const operations={
  str:[0x6000,4],ldr:[0x6800,4],strb:[0x7000,1],ldrb:[0x7800,1],
  strh:[0x8000,2],ldrh:[0x8800,2],
};
const initial=0x813cf287,neighbor=0x56af743b,source=0x96a5cc71;
function build(file,mutant){
  const cart=Buffer.alloc(0x20000),rows=[],stride=0xa0;
  const w=(p,n)=>cart.writeUInt32LE(n>>>0,p),h=(p,n)=>cart.writeUInt16LE(n,p);
  const branch=(p,d)=>w(p,0xea000000|(((d-p-8)>>2)&0xffffff));
  const load=(p,r,d)=>w(p,0xe59f0000|(r<<12)|(d-p-8));
  branch(0,0xc0);cart[0xb2]=0x96;w(0xc0,0xe321f0df);branch(0xc4,0x200);
  for(const phase of [0,2])for(const bank of [0x02010000,0x03006000])
  for(const lane of [0,1,2,3])for(const [op,[,scale]] of Object.entries(operations))
  for(const imm of [0,1,31])for(const alias of [false,true]){
    const i=rows.length,p=0x200+i*stride,t=p+0x50+phase,q=p+0x58,pool=p+0x28;
    const flags=alias?0xb0000000:0x40000000,rd=alias?0:1;
    const modify=mutant&&phase===2&&bank===0x03006000&&lane===1&&op==="str"&&imm===0&&alias;
    const actual=modify?"strb":op,[baseOp,width]=operations[actual];
    const base=bank+lane-scale*imm;
    let r0=base,r1=source;
    const data=alias?base:source,after=Array.from({length:4},(_,k)=>(initial>>>(8*k))&255);
    if(actual.startsWith("ldr")){
      const load=width===1?after[lane]:width===2?(
        lane%2===0?after[lane]+after[lane+1]*256:after[lane]+after[lane-1]*0x1000000
      ):after.reduce((n,b,k)=>n+b*256**((k-lane+4)%4),0);
      if(alias)r0=load;else r1=load;
    }else{
      const aligned=lane&~(width-1);
      for(let k=0;k<width;k++)after[aligned+k]=(data>>>(8*k))&255;
    }
    rows.push({want:[r0,r1,after.reduce((n,b,k)=>n+b*256**k,0),neighbor,flags],
      label:[phase,bank.toString(16),lane,op,imm,alias].join("/"),mutate:modify});
    [[0,base],[1,source],[2,bank],[3,initial],[4,neighbor],[5,flags],[6,ROM+t+1],
      [9,SINK+ROW*i],[12,ROM+q]].forEach(([r,n],k)=>{load(p+4*k,r,pool+4*k);w(pool+4*k,n);});
    // Emit the stores and interworking branch before the literal pool; the first 9 LDRs
    // consume 36 bytes, so use the landing pad beyond the result record.
    branch(p+0x24,p+0x80);
    [0xe5823000,0xe5824004,0xe128f005,0xe12fff16].forEach((n,k)=>w(p+0x80+4*k,n));
    h(t,baseOp|(imm<<6)|rd);h(t+2,0x4760);
    [0xe5890000,0xe5891004,0xe5923000,0xe5893008,0xe5924004,0xe589400c,
      0xe10f5000,0xe205520f,0xe5895010].forEach((n,k)=>w(q+4*k,n));
    branch(q+36,p+stride);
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
  const stock=parse(run("python3",["-c",native,path.join(repo,"tools/tests/dma-writeonly-openbus-oracle.py"),oracle,cart,rows.length,MARK]));
  run(process.execPath,[path.join(repo,"tools/recompiler.js"),cart,"4096","--java-dir",gen,"--no-cartridge","--audit",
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
      int p=${SINK}+20*i;
      for(int k=0;k<5;k++)System.out.printf(k==4?"%08x%n":"%08x ",g.rw(p+4*k));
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
      for(let k=0;k<5;k++)if(k===2)assert.notEqual(other.stock[i][k],base.stock[i][k]);
      else assert.equal(other.stock[i][k],base.stock[i][k]);
    }else assert.deepEqual(other.stock[i],base.stock[i],"mutation leaked at "+i);
  }
  console.log("PASS 576 cold Thumb immediate transfer cases, 2880 words per engine; pinned mGBA = detached Java = byte-lane model; isolated store-width mutation");
}finally{fs.rmSync(dir,{recursive:true,force:true});}

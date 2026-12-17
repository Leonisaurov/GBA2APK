"use strict";
// Cold Thumb address formation distinguishes aligned PC from unaligned SP.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process");
assert.equal(process.argv.length,3,"usage: node detached-thumb-address-formation-stock.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]), repo=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-thumb-address-formation-"));
const ROM=0x08000000,SINK=0x02004000,MARK=0x6acc9875,ROW=40;
function build(file,mutant){
  const cart=Buffer.alloc(0x40100),rows=[],stride=0xd0;
  const w=(p,n)=>cart.writeUInt32LE(n>>>0,p),h=(p,n)=>cart.writeUInt16LE(n,p);
  const branch=(p,d)=>w(p,0xea000000|(((d-p-8)>>2)&0xffffff));
  const load=(p,r,d)=>w(p,0xe59f0000|(r<<12)|(d-p-8));
  branch(0,0xc0);cart[0xb2]=0x96;w(0xc0,0xe321f0df);branch(0xc4,0x200);
  for(const phase of [0,2])for(const sel of [0,1])
  for(const sp of [0x02015803,0xfffffffd])for(const imm of [0,1,63,128,255])
  for(let rd=0;rd<8;rd++){
    const i=rows.length,p=0x200+i*stride,t=p+0x3c+phase,q=p+0x44,pool=p+0x80;
    const flags=[0xa0000000,0x50000000,0xf0000000,0][(rd+imm)&3];
    const mutate=mutant&&phase===2&&sel===0&&sp===0xfffffffd&&imm===255&&rd===6;
    const useSp=sel^Number(mutate);
    const before=[...Array(8)].map((_,j)=>0x13560090+j*0x01330507);
    const after=before.slice();
    const operand=useSp?sp:Math.floor((ROM+t+4)/4)*4;
    after[rd]=(operand+4*imm)>>>0;
    rows.push({want:[...after,sp,flags],label:[phase,sel,sp.toString(16),imm,rd].join("/"),mutate});
    const literals=[...before.map((n,r)=>[r,n]),[13,sp],[8,SINK+ROW*i],[9,ROM+q],[10,ROM+t+1],[12,flags]];
    literals.forEach(([r,n],k)=>{load(p+4*k,r,pool+4*k);w(pool+4*k,n);});
    w(p+52,0xe128f00c); // MSR CPSR_f,r12
    w(p+56,0xe12fff1a); // BX r10
    h(t,0xa000|(useSp<<11)|(rd<<8)|imm);
    h(t+2,0x4748); // BX r9
    // The instruction under test is the first retired Thumb instruction.
    for(let r=0;r<8;r++)w(q+4*r,0xe5880000|(r<<12)|4*r);
    [0xe588d020,0xe10fc000,0xe20cc20f,0xe588c024]
      .forEach((n,k)=>w(q+32+4*k,n));
    branch(q+48,p+stride);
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
assert pos>=count*40 and state.find(marker,pos+1)==-1
for i in range(count):
    print(" ".join(f"{v:08x}" for v in struct.unpack_from("<10I",state,pos-count*40+i*40)))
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
  const audit=JSON.parse(fs.readFileSync(path.join(cwd,"audit.json"),"utf8"));
  assert.equal(audit.budgetReached,false);assert.equal(audit.coverage.missingRoutes.routes,0);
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
      int p=${SINK}+${ROW}*i;
      for(int k=0;k<10;k++)System.out.printf(k==9?"%08x%n":"%08x ",g.rw(p+4*k));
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
  return {rows,stock,output};
}
try{
  const base=trial(false),other=trial(true);
  assert.equal(other.rows.filter(r=>r.mutate).length,1);
  assert.equal(base.rows.length,320);
  for(let i=0;i<other.rows.length;i++){
    if(other.rows[i].mutate){
      assert.equal(other.stock[i][6],0x3f9,"SP low bits survive addition and unsigned wrap");
      assert.notEqual(base.stock[i][6],other.stock[i][6],"selector changes only the destination");
      for(let k=0;k<10;k++)if(k!==6)assert.equal(other.stock[i][k],base.stock[i][k]);
    }else assert.deepEqual(other.stock[i],base.stock[i],"selector mutation leaked at "+i);
  }
  console.log("PASS 320 cold Thumb ADR/ADD SP cases, 3200 words per engine; pinned mGBA = ROM-free Java = independent address arithmetic, one S-bit mutant");
}finally{fs.rmSync(dir,{recursive:true,force:true});}

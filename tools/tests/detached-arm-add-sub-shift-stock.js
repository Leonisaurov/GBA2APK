"use strict";
// Cold A32 ADD/SUB/RSB with Operand2 shifted by a register, exact flags and aliases.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process");
assert.equal(process.argv.length,3,"usage: node detached-arm-add-sub-shift-stock.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]), repo=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-arm-plain-shift-"));
const ROM=0x08000000,SINK=0x02004000,MARK=0x6acc9875,ROW=12;
const LIMIT=0x100000000n,HALF=LIMIT>>1n;
const signed=n=>n>=HALF?n-LIMIT:n;
// lhs, rhs, full Rs. The ARM shifter uses only the low byte of Rs.
const vectors=[[0,0xffffffff,0],[0x7fffffff,1,0x100],[0x80000000,0x80000000,1],
 [0xffffffff,0x80000000,31],[0x80000000,1,32],[0,0x80000000,33],
 [0x7fffffff,0x80000001,255],[0xffffffff,1,257]];
function shift(op,value,n){
  const x=BigInt(value),k=BigInt(n&255);
  if(k===0n)return x;
  if(op===0)return BigInt.asUintN(32,x<<k);
  if(op===1)return x>>k;
  if(op===2)return BigInt.asUintN(32,signed(x)>>k);
  const rot=k%32n;
  return BigInt.asUintN(32,(x>>rot)|(x<<(32n-rot)));
}
function build(file,mutant){
  const cart=Buffer.alloc(0x40100),rows=[],stride=0x80;
  const w=(p,n)=>cart.writeUInt32LE(n>>>0,p);
  const branch=(p,d)=>w(p,0xea000000|(((d-p-8)>>2)&0xffffff));
  const load=(p,r,d)=>w(p,0xe59f0000|(r<<12)|(d-p-8));
  branch(0,0xc0);cart[0xb2]=0x96;w(0xc0,0xe321f0df);branch(0xc4,0x200);
  for(const [vi,[l,r,n]] of vectors.entries())for(const kind of [0,1,2,3])
  for(const mode of [4,2,3])for(const set of [0,1])for(const executes of [0,1]){
    const i=rows.length,p=0x200+i*stride,pool=p+0x60;
    const rd=vi%2?3:4,modify=mutant&&vi===1&&kind===2&&mode===4&&set&&executes;
    const op=modify?2:mode, f=(vi%2?0x10000000:0xb0000000)+executes*0x40000000;
    const s=shift(kind,r,n),a=op===3?s:BigInt(l),b=op===3?BigInt(l):s,add=op===4;
    const u=add?a+b:a-b, raw=add?signed(a)+signed(b):signed(a)-signed(b);
    const v=Number(BigInt.asUintN(32,u));
    const nzcv=(v>=2147483648?0x80000000:0)+(v===0?0x40000000:0)+
      ((add?u>=LIMIT:u>=0n)?0x20000000:0)+(raw< -HALF||raw>=HALF?0x10000000:0);
    rows.push({want:[executes&&rd===3?v:l,executes&&rd===4?v:r,(executes&&set?nzcv:f)+0xdf],
      label:[vi,kind,mode,set,executes].join("/"),mutate:modify});
    let q=p,k=0;
    const emit=n=>{w(q,n);q+=4;};
    const literal=(reg,n)=>{load(q,reg,pool+4*k);w(pool+4*k++,n);q+=4;};
    [[3,l],[4,r],[7,SINK+ROW*i],[9,f],[2,n]].forEach(([reg,w])=>literal(reg,w));
    emit(0xe128f009);
    emit((op<<21)|(set<<20)|(3<<16)|(rd<<12)|(2<<8)|(kind<<5)|0x10|4);
    [0xe10f9000,0xe5873000,0xe5874004,0xe5879008].forEach(emit);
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
try {
  const base=trial(false),other=trial(true);
  assert.equal(other.rows.filter(r=>r.mutate).length,1);
  for(let i=0;i<other.rows.length;i++){
    if(other.rows[i].mutate){
      assert.notEqual(other.stock[i][0],base.stock[i][0]);
      assert.equal(other.stock[i][1],base.stock[i][1]);
      assert.notEqual(other.stock[i][2],base.stock[i][2]);
    } else assert.deepEqual(other.stock[i],base.stock[i],"mutation leaked at "+i);
  }
  console.log("PASS 384 cold ARM ADD/SUB/RSB Operand2 register-shift cases (1152 words per engine); exact flags and aliases; isolated ADD→SUB mutant");
}finally{fs.rmSync(dir,{recursive:true,force:true});}

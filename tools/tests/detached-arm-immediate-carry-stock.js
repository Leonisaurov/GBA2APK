"use strict";
// Cold ARM7 ADC/SBC/RSC with rotated immediates, predicates and destination aliases.
// The original C is an operand, and arithmetic C ignores the rotation carry.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process");
assert.equal(process.argv.length,3,"usage: node detached-arm-immediate-carry-stock.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]), repo=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-arm-immediate-carry-"));
const ROM=0x08000000,SINK=0x02004000,MARK=0x6acc9875,END_MARK=0x395acb17,BEGIN_MARK=0x42ceb199,SPAN_MARK=0xed2938f0;

const inputs=[0,1,0xffffffff,0x7fffffff,0x80000000,0x80000001,0xe0010203];
const immediates=[[0,0],[1,0],[0x80,4],[0xff,4],[2,1]];
const u32=n=>Number(BigInt.asUintN(32,n));
const s32=n=>BigInt.asIntN(32,BigInt(n));
function build(file,mutant,start){
  const stride=0x70, cart=Buffer.alloc(0x40100), rows=[];
  const w=(p,n)=>cart.writeUInt32LE(n>>>0,p);
  const branch=(p,d)=>w(p,0xea000000|(((d-p-8)>>2)&0xffffff));
  const load=(p,r,d)=>w(p,0xe59f0000|(r<<12)|(d-p-8));
  branch(0,0xc0);cart[0xb2]=0x96;w(0xc0,0xe321f0df);branch(0xc4,0x100);
  load(0x100,7,0x120);load(0x104,0,0x124);w(0x108,0xe5870000);
  load(0x10c,0,0x128);w(0x110,0xe5870004);branch(0x114,start);
  w(0x120,SINK-8);w(0x124,BEGIN_MARK);w(0x128,SPAN_MARK);
  for(const op of [5,6,7])for(const flags of [0,1])
  for(const [k,x] of inputs.entries())
  for(const [n,[imm,rot]] of immediates.entries())
  for(const [cond,seed] of [[14,0x10000000],[14,0x20000000],[0,0xf0000000],[0,0xa0000000]]){
    const i=rows.length,p=start+i*stride,pool=p+0x54;
    const rd=(k+n)&1?0:1,old=0x357ba993;
    const modify=mutant&&op===5&&flags===1&&k===3&&n===0&&cond===14&&seed===0x20000000;
    const initial=modify?0:seed,borrow=1n-BigInt((initial>>>29)&1);
    const shift=BigInt(rot*2),arg=BigInt(imm);
    const y=u32((arg>>shift)|(arg<<(32n-shift)));
    const taken=cond===14||Boolean(initial&0x40000000);
    const lhs=op===7?y:x,rhs=op===7?x:y;
    const raw=op===5?BigInt(x)+BigInt(y)+1n-borrow:BigInt(lhs)-BigInt(rhs)-borrow;
    const signed=op===5?s32(x)+s32(y)+1n-borrow:s32(lhs)-s32(rhs)-borrow;
    const result=taken?u32(raw):rd===0?x:old;
    const carry=op===5?raw>=0x100000000n:raw>=0n;
    const overflow=signed>0x7fffffffn||signed< -0x80000000n;
    const status=flags&&taken?Number(result>=0x80000000)*0x80000000+Number(result===0)*0x40000000+
      Number(carry)*0x20000000+Number(overflow)*0x10000000:initial;
    rows.push({want:[result,status,rd===0?result:x,rd===1?result:old],label:[op,flags,k,n,cond,seed].join("/"),mutate:modify});
    [[0,x],[1,old],[4,initial],[6,0xf0000000],[7,SINK+16*i]].forEach(([reg,v],j)=>{
      load(p+4*j,reg,pool+4*j);w(pool+4*j,v);
    });
    const instruction=(cond<<28)|0x02000000|(op<<21)|(flags<<20)|(rd<<12)|(rot<<8)|imm;
    [0xe128f004,instruction,0xe10f4000,0xe0044006,0xe5870000|(rd<<12),0xe5874004,0xe5870008,0xe587100c]
      .forEach((v,j)=>w(p+20+4*j,v));
    branch(p+52,p+stride);
  }
  const tail=start+stride*rows.length,end=tail+24;
  load(tail,0,end+4);load(tail+4,7,end+8);w(tail+8,0xe5870000);
  load(tail+12,0,end+12);w(tail+16,0xe5870004);w(tail+20,0xe3a00000);
  w(end+4,MARK);w(end+8,SINK+16*rows.length);w(end+12,END_MARK);branch(end,end);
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
count=int(sys.argv[4]);marker=struct.pack("<II",int(sys.argv[5]),int(sys.argv[6]))
anchor=struct.pack("<II",int(sys.argv[7]),int(sys.argv[8]))
starts=[n for n in range(0x1000,len(state)-count*16-16,4)
        if state[n:n+8]==anchor and state[n+8+count*16:n+16+count*16]==marker]
assert len(starts)==1, f"unique matching guest nonce span: {starts}"
pos=starts[0]+8+count*16
for i in range(count):
    print(" ".join(f"{v:08x}" for v in struct.unpack_from("<4I",state,pos-count*16+i*16)))
`;
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const j=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const parse=s=>s.trim().split("\n").map(r=>r.split(" ").map(v=>Number.parseInt(v,16)));
function trial(mutant,start=0x200){
  const cwd=fs.mkdtempSync(path.join(dir,"trial-")),cart=path.join(cwd,"fixture.gba");
  const gen=path.join(cwd,"gen"),classes=path.join(cwd,"classes"),probe=path.join(cwd,"Probe.java");
  const {rows,done}=build(cart,mutant,start),run=(bin,args)=>execFileSync(bin,args,{cwd,encoding:"utf8",timeout:120000});
  const stock=parse(run("python3",["-c",native,path.join(repo,"tools/tests/dma-writeonly-openbus-oracle.py"),oracle,cart,rows.length,MARK,END_MARK,BEGIN_MARK,SPAN_MARK]));
  run(process.execPath,[path.join(repo,"tools/recompiler.js"),cart,"3300","--java-dir",gen,"--no-cartridge","--audit",
    path.join(cwd,"audit.json"),"--profile",path.join(repo,"tools/profile-empty.json")]);
  fs.unlinkSync(cart);
  fs.writeFileSync(probe,`
package com.gba2apk.game;
final class Probe {
  public static void main(String[] argv){
    if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge required");
    Game g=new Game(new byte[0]);
    g.stepFrame(600000);
    if(g.rw(${SINK-8})!=(int)${BEGIN_MARK}L||g.rw(${SINK-4})!=(int)${SPAN_MARK}L||g.R[15]!=${done}||(g.CPSR&32)!=0||g.rw(${SINK+16*rows.length})!=${MARK}||g.rw(${SINK+16*rows.length+4})!=${END_MARK})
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
  const base=trial(false),relocated=trial(false,0xa04),other=trial(true);
  assert.deepEqual(relocated.stock,base.stock,"relocation changes addresses, not observations");
  assert.equal(other.rows.filter(r=>r.mutate).length,1);
  for(let i=0;i<other.rows.length;i++){
    if(other.rows[i].mutate){
      assert.deepEqual(base.stock[i],[0x80000000,0x90000000,0x80000000,0x357ba993]);
      assert.deepEqual(other.stock[i],[0x7fffffff,0,0x7fffffff,0x357ba993]);
    }else assert.deepEqual(other.stock[i],base.stock[i],"mutation leaked at "+i);
  }
  console.log(`PASS ${base.rows.length*2} cold ARM immediate carry cases; stock mGBA = detached Java = exact BigInt model; seeded carry mutation isolates destination and NV`);
}finally{fs.rmSync(dir,{recursive:true,force:true});}

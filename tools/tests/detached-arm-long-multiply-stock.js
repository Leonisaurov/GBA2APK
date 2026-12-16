"use strict";
// Cold ARM7 long multiplies: signed/unsigned, accumulate, predicates, and
// full-width zero/negative flags. C is architecturally unpredictable with S.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process");
assert.equal(process.argv.length,3,"usage: node detached-arm-long-multiply-stock.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]), repo=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-arm-long-multiply-"));
const ROM=0x08000000,SINK=0x02004000,MARK=0x6acc9875,END_MARK=0x395acb17,BEGIN_MARK=0x42ceb199,SPAN_MARK=0xed2938f0;

const values=[
  [0,0,0,0],[0x10000,0x10000,0,0],
  [0xffffffff,2,0,0],[0x80000000,0xffffffff,0,0],
  [0xffffffff,0xffffffff,0xffffffff,0xffffffff],
  [1,1,0xffffffff,0],[1,1,0xffffffff,0xffffffff],
  [0x7fffffff,0x80000000,0xabcdef01,0xf1234567],
];
function build(file,mutant,start){
  const stride=0x70, cart=Buffer.alloc(0x40100), rows=[];
  const w=(p,n)=>cart.writeUInt32LE(n>>>0,p);
  const branch=(p,d)=>w(p,0xea000000|(((d-p-8)>>2)&0xffffff));
  const load=(p,r,d)=>w(p,0xe59f0000|(r<<12)|(d-p-8));
  branch(0,0xc0);cart[0xb2]=0x96;w(0xc0,0xe321f0df);branch(0xc4,0x100);
  load(0x100,7,0x120);load(0x104,0,0x124);w(0x108,0xe5870000);
  load(0x10c,0,0x128);w(0x110,0xe5870004);branch(0x114,start);
  w(0x120,SINK-8);w(0x124,BEGIN_MARK);w(0x128,SPAN_MARK);
  for(const signed of [0,1])for(const acc of [0,1])for(const flags of [0,1])
  for(const [k,[x,y,lo,hi]] of values.entries())
  for(const [cond,initial] of [[14,0x30000000],[0,0xf0000000],[0,0xa0000000]]){
    const i=rows.length,p=start+i*stride,pool=p+0x54;
    const modify=mutant&&signed===0&&acc===0&&flags===1&&k===2&&cond===14;
    const actual=modify?1:signed, taken=cond===14||Boolean(initial&0x40000000);
    const input=n=>actual?BigInt.asIntN(32,BigInt(n)):BigInt(n);
    const initialPair=(BigInt(hi)<<32n)|BigInt(lo);
    const product=taken?BigInt.asUintN(64,input(x)*input(y)+(acc?initialPair:0n)):initialPair;
    // C is not predictable on ARM7 when S executes. Failed predicates and the
    // no-S encoding must preserve all four input flags, including C.
    const mask=flags&&taken?0xd0000000:0xf0000000;
    const status=flags&&taken?Number(product>>63n)*0x80000000+Number(product===0n)*0x40000000+(initial&0x10000000):initial;
    rows.push({want:[Number(product&0xffffffffn),Number(product>>32n),status,x],
      label:[signed,acc,flags,k,cond,initial.toString(16)].join("/"),mutate:modify});
    [[0,x],[1,y],[2,lo],[3,hi],[4,initial],[6,mask],[7,SINK+16*i]].forEach(([reg,n],j)=>{
      load(p+4*j,reg,pool+4*j);w(pool+4*j,n);
    });
    const instruction=(cond<<28)|0x00832190|(actual<<22)|(acc<<21)|(flags<<20);
    [0xe128f004,instruction,0xe10f4000,0xe0044006,0xe5872000,0xe5873004,0xe5874008,0xe587000c]
      .forEach((n,j)=>w(p+28+4*j,n));
    branch(p+60,p+stride);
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
  run(process.execPath,[path.join(repo,"tools/recompiler.js"),cart,"1800","--java-dir",gen,"--no-cartridge","--audit",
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
      // UMULLS 0xffffffff * 2 => 00000001:fffffffe;
      // SMULLS -1 * 2 => ffffffff:fffffffe, sets N only.
      assert.equal(other.stock[i][0],base.stock[i][0]);
      assert.equal(other.stock[i][1],0xffffffff);
      assert.equal((other.stock[i][2]^base.stock[i][2])>>>0,0x80000000);
      assert.equal(other.stock[i][3],base.stock[i][3]);
    }else assert.deepEqual(other.stock[i],base.stock[i],"mutation leaked at "+i);
  }
  console.log(`PASS ${base.rows.length*2} cold ARM long-multiply cases; stock mGBA = detached Java = exact BigInt model; signedness mutation changes only high word and N`);
}finally{fs.rmSync(dir,{recursive:true,force:true});}

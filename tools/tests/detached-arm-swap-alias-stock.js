"use strict";
// Original cold cartridge, no captured profile. SWP/SWPB permit Rd=Rm;
// Rn remains distinct. Compare the old-value result and write together.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process");
assert.equal(process.argv.length,3,"usage: node detached-arm-swap-alias-stock.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]), repo=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-swp-alias-"));
const ROM=0x08000000,SINK=0x02004000,REGIONS=[0x02002000,0x03002000];
const OLD=0x9180a51f,INPUT=0xfa40ca03,LEFT=0xa12bfb44,RIGHT=0x8174a099,MARK=0x6acc9875;
const sim=(byte,lane,flags,take,addr)=>{
  const a=Buffer.alloc(4);
  a.writeUInt32LE(OLD);
  const order=Array.from({length:4},(_,i)=>a[(i+lane)&3]);
  const value=byte?a[lane]:Buffer.from(order).readUInt32LE();
  if(take){
    if(byte)a[lane]=INPUT&255;
    else a.writeUInt32LE(INPUT);
  }
  return [take?value:INPUT,a.readUInt32LE(),LEFT,RIGHT,flags>>>0,addr];
};
function build(file,mutant){
  const cart=Buffer.alloc(0x40100),rows=[],stride=0xc0;
  const w=(p,n)=>cart.writeUInt32LE(n>>>0,p);
  const branch=(p,d)=>w(p,0xea000000|(((d-p-8)>>2)&0xffffff));
  const load=(p,r,d)=>w(p,0xe59f0000|(r<<12)|(d-p-8));
  branch(0,0xc0);cart[0xb2]=0x96;w(0xc0,0xe321f0df);branch(0xc4,0x200);
  for(const region of REGIONS)for(const byte of [0,1])for(const lane of [0,1,2,3])
  for(const [pred,flags] of [[14,0xb0000000],[0,0xd0000000],[0,0xa0000000],[1,0x70000000],[1,0x90000000]]){
    const i=rows.length,p=0x200+stride*i,pool=p+0x90,addr=region+lane;
    const changeCond=mutant&&i===2,changeWidth=mutant&&i===56;
    // Only two authored mutations: take previously skipped EQ, and invert
    // width on a nonzero lane. All other rows stay byte-for-byte identical.
    const cond=changeCond?14:pred,b=changeWidth?byte^1:byte;
    const z=(flags>>>30)&1,take=cond===14||(cond===0?z:!z);
    rows.push({want:sim(b,lane,flags,take,addr),label:[addr.toString(16),byte,pred,flags>>>28].join("/"),
      mutate:changeCond||changeWidth});
    [[0,addr],[1,INPUT],[2,region],[3,OLD],[4,LEFT],[5,RIGHT],[6,flags],[7,SINK+24*i]].forEach(([r,n],j)=>{
      load(p+4*j,r,pool+4*j);w(pool+4*j,n);
    });
    const q=p+32;
    [0xe5823000,0xe5024004,0xe5825004,0xe128f006,
      (cond<<28)|0x01001091|(b<<22), // SWP{B}<cond> r1,r1,[r0]
      0xe10f6000,0xe206620f,0xe5923000,0xe5124004,0xe5925004,
      0xe5871000,0xe5873004,0xe5874008,0xe587500c,0xe5876010,0xe5870014
    ].forEach((ins,j)=>w(q+4*j,ins));
    branch(q+64,p+stride);
  }
  const tail=0x200+stride*rows.length,end=tail+12;
  load(tail,0,end+4);load(tail+4,7,end+8);w(tail+8,0xe5870000);
  w(end+4,MARK);w(end+8,SINK+24*rows.length);branch(end,end);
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
assert pos>=count*24 and state.find(marker,pos+1)==-1
for i in range(count):
    print(" ".join(f"{v:08x}" for v in struct.unpack_from("<6I",state,pos-count*24+i*24)))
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
    if(g.R[15]!=${done}||(g.CPSR&32)!=0||g.rw(${SINK+24*rows.length})!=${MARK})
      throw new AssertionError("terminal ARM loop not reached");
    for(int i=0;i<${rows.length};i++){
      int p=${SINK}+24*i;
      System.out.printf("%08x %08x %08x %08x %08x %08x%n",g.rw(p),g.rw(p+4),g.rw(p+8),g.rw(p+12),g.rw(p+16),g.rw(p+20));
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
  assert.equal(other.rows.filter(r=>r.mutate).length,2);
  for(let i=0;i<other.rows.length;i++){
    if(other.rows[i].mutate)assert.notDeepEqual(other.stock[i],base.stock[i],"mutation invisible at "+i);
    else assert.deepEqual(other.stock[i],base.stock[i],"mutation leaked at "+i);
  }
  console.log("PASS 80 cold legal SWP/SWPB alias, predicate and lane vectors; stock mGBA = detached Java = independent bytes; two checked mutations");
}finally{fs.rmSync(dir,{recursive:true,force:true});}

"use strict";
// Cold ARM CMP/CMN with shifted Operand2; test flags and absence of writeback.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process");
assert.equal(process.argv.length,3,"usage: node detached-arm-compare-shifter-stock.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]), repo=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-arm-compare-shifter-"));
const ROM=0x08000000,SINK=0x02004000,MARK=0x6ae3ab57,KEEP=0x56d0a1c4;
const forms=[[0x00,"lsl0"],[0x20,"lsr32"],[0x40,"asr32"],[0x60,"rrx"],[0xf80,"lsl31"]];
const pairs=[[0,0,0],[1,1,1],[0x80000000,0x80000000,0],[0x7fffffff,2,0],
  [0xffffffff,0x80000001,1],[0x5a5aa5a5,0xffffffff,1]];
const ops=[[10,"cmp"],[11,"cmn"]];
const U=x=>BigInt.asUintN(32,x), S=x=>BigInt.asIntN(32,x);
function model(op,x,y,form,initial,execute){
  const a=BigInt(x), b=BigInt(y), c=Boolean(initial&0x20000000);
  const sh=form==="lsl0"?b:form==="lsr32"?0n:form==="asr32"?U(S(b)>>32n)
    :form==="rrx"?(b>>1n)+(c?0x80000000n:0n):U(b<<31n);
  const raw=op==="cmp"?a-sh:a+sh;
  const signed=op==="cmp"?S(a)-S(sh):S(a)+S(sh);
  const n=U(raw), carry=op==="cmp"?a>=sh:raw>0xffffffffn;
  const v=signed < -0x80000000n || signed > 0x7fffffffn;
  const flags=execute ? (n>=0x80000000n?0x80000000:0)+(n===0n?0x40000000:0)
      +(carry?0x20000000:0)+(v?0x10000000:0) : initial;
  return [x,y,KEEP,flags,((flags>>>29)&1)+((flags>>>27)&2)];
}
function build(file,mutant){
  const cart=Buffer.alloc(0x40100),rows=[],stride=0x80;
  const w=(p,n)=>cart.writeUInt32LE(n>>>0,p);
  const branch=(p,d)=>w(p,0xea000000|(((d-p-8)>>2)&0xffffff));
  const load=(p,r,d)=>w(p,0xe59f0000|(r<<12)|(d-p-8));
  branch(0,0xc0);cart[0xb2]=0x96;w(0xc0,0xe321f0df);branch(0xc4,0x200);
  for(const [code,op] of ops)
  for(const [form,kind] of forms)
  for(const [k,[x,y,c]] of pairs.entries())
  for(const [cond,z,v] of [[14,0,1],[0,1,0],[0,0,1]]){
    const i=rows.length,p=0x200+i*stride,pool=p+0x60;
    const modify=mutant&&op==="cmp"&&kind==="lsl0"&&k===2&&cond===14;
    const initial=0x80000000+z*0x40000000+c*0x20000000+v*0x10000000;
    rows.push({want:model(modify?"cmn":op,x,y,kind,initial,cond===14||z),
      label:op+"/"+kind+"/"+k+"/"+cond+"/"+z,mutate:modify});
    [[0,x],[1,y],[2,KEEP],[4,initial],[7,SINK+20*i]].forEach(([reg,n],j)=>{
      load(p+4*j,reg,pool+4*j);w(pool+4*j,n);
    });
    const instruction=(cond<<28)|0x00100000|((modify?11:code)<<21)|form|1;
    [0xe128f004,instruction,0xe3a03000,0x23a03001,0x63833002,
      0xe10f4000,0xe204420f,0xe5870000,0xe5871004,0xe5872008,0xe587400c,0xe5873010,
    ].forEach((n,j)=>w(p+20+4*j,n));
    branch(p+72,p+stride);
  }
  const tail=0x200+stride*rows.length,end=tail+12;
  load(tail,0,end+4);load(tail+4,7,end+8);w(tail+8,0xe5870000);
  w(end+4,MARK);w(end+8,SINK+20*rows.length);branch(end,end);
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
  run(process.execPath,[path.join(repo,"tools/recompiler.js"),cart,"1600","--java-dir",gen,"--no-cartridge","--audit",
    path.join(cwd,"audit.json"),"--profile",path.join(repo,"tools/profile-empty.json")]);
  fs.unlinkSync(cart);
  fs.writeFileSync(probe,`
package com.gba2apk.game;
final class Probe {
  public static void main(String[] argv){
    if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge required");
    Game g=new Game(new byte[0]);
    g.stepFrame(600000);
    if(g.R[15]!=${done}||(g.CPSR&32)!=0||g.rw(${SINK+20*rows.length})!=${MARK})
      throw new AssertionError("terminal ARM loop not reached");
    for(int i=0;i<${rows.length};i++){
      int p=${SINK}+20*i;
      System.out.printf("%08x %08x %08x %08x %08x%n",g.rw(p),g.rw(p+4),g.rw(p+8),g.rw(p+12),g.rw(p+16));
    }
  }
}
`);
  run(j,["-Xmx380m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
    "--release","8","-d",classes,...src(gen),...src(path.join(repo,"java/src/com/gba2apk/game")),probe]);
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
      assert.deepEqual(base.stock[i],[0x80000000,0x80000000,KEEP,0x60000000,1]);
      assert.deepEqual(other.stock[i],[0x80000000,0x80000000,KEEP,0x70000000,3]);
    }else assert.deepEqual(other.stock[i],base.stock[i],"mutation leaked at "+i);
  }
  console.log("PASS 180 cold ARM CMP/CMN Operand2 cases, 900 words per engine; stock mGBA = detached Java = exact integer oracle; isolated opcode-bit mutation affects overflow only");
}finally{fs.rmSync(dir,{recursive:true,force:true});}

"use strict";
// Cold Thumb ADC/SBC. Check unsigned carry and signed overflow separately,
// with both input carries and flag consumers before returning to ARM.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process");
assert.equal(process.argv.length,3,"usage: node detached-thumb-carry-arithmetic-stock.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]), repo=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-thumb-carry-arithmetic-"));
const ROM=0x08000000,SINK=0x02004000,MARK=0x6acc9875,ROW=32;
const inspected=[0,1,3,11,13,14];
const values=[[0,0],[0,1],[1,0],[0x80000000,1],[0x7fffffff,0xffffffff],
  [0,0xffffffff],[0xffffffff,0x7fffffff],[0x80000001,0x7fffffff],
  [0xffffffff,0xffffffff],[0x10000000,0x10000000]];
function calculate(op,a,b,carry){
  const adjustment=BigInt(op===5?carry:carry-1);
  const unsigned=op===5?BigInt(a)+BigInt(b)+adjustment:BigInt(a)-BigInt(b)+adjustment;
  const sa=BigInt.asIntN(32,BigInt(a)),sb=BigInt.asIntN(32,BigInt(b));
  const signed=op===5?sa+sb+adjustment:sa-sb+adjustment;
  const result=BigInt.asUintN(32,unsigned);
  const n=!!(result>>31n),z=result===0n,c=op===5?unsigned>0xffffffffn:unsigned>=0n;
  const v=signed < -0x80000000n || signed > 0x7fffffffn;
  return [Number(result),n*0x80000000+z*0x40000000+c*0x20000000+v*0x10000000,c+2*z+4*v];
}
function build(file,mutant){
  const cart=Buffer.alloc(0x40100),rows=[];
  const w=(p,n)=>cart.writeUInt32LE(n>>>0,p),h=(p,n)=>cart.writeUInt16LE(n,p);
  const branch=(p,d)=>w(p,0xea000000|(((d-p-8)>>2)&0xffffff));
  const load=(p,r,d)=>w(p,0xe59f0000|(r<<12)|(d-p-8));
  const pts=[[0,1],[1,0],[3,3]],phase2=0x10004;
  let tail=0;
  branch(0,0xc0);cart[0xb2]=0x96;w(0xc0,0xe321f0df);branch(0xc4,0x200);
  for(const phase of [0,2]){
    const stride=0xe0+(phase?4:0),start=phase?phase2:0x200;
    let row=0;
    for(const op of [5,6])for(const carry of [0,1])for(const [rd,rs] of pts)
    for(const [k,[a,b]] of values.entries()){
      const i=rows.length,p=start+row++*stride,t=p+0x50+phase,q=p+0x68,pool=p+0xac;
      const modify=mutant&&phase===2&&op===5&&carry===0&&rd===0&&k===5;
      const incoming=carry^Number(modify);
      const flags=([0x80000000,0x50000000,0xd0000000,0][k&3]|(incoming<<29))>>>0;
      const inputs=Object.fromEntries(inspected.map((reg,n)=>[reg,0x21337103+n*0x01030361+k*0x23]));
      inputs[rd]=a;
      if(rs!==rd)inputs[rs]=b;
      const [result,expectedFlags,consumers]=calculate(op,inputs[rd],inputs[rs],incoming);
      rows.push({want:[...inspected.map(x=>x===rd?result:inputs[x]),expectedFlags,consumers],
        label:[phase,op,carry,rd,rs,k].join("/"),mutate:modify});
      [...inspected.map(reg=>[reg,inputs[reg]]),[4,flags],[6,ROM+t+1],[7,SINK+ROW*i],
        [12,ROM+q]].forEach(([reg,n],j)=>{load(p+4*j,reg,pool+4*j);w(pool+4*j,n);});
      [0xe3a02000,0xe3a08001,0xe3a09002,0xe3a0a004,0xe128f004,0xe12fff16]
        .forEach((ins,j)=>w(p+44+4*j,ins));
      // BCC, BNE, BVC skip flag-neutral high ADDs when the bit is clear.
      [0x4000|(op<<6)|(rs<<3)|rd,0xd300,0x4442,0xd100,0x444a,0xd700,0x4452,0x4760]
        .forEach((ins,j)=>h(t+2*j,ins));
      inspected.forEach((reg,j)=>w(q+4*j,0xe5870000|(reg<<12)|4*j));
      [0xe10f4000,0xe204420f,0xe5874018,0xe587201c].forEach((n,j)=>w(q+24+4*j,n));
      const next=p+stride;
      branch(q+40,row===4*pts.length*values.length&&phase===0?phase2:next);
      tail=next;
    }
  }
  const end=tail+12;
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
assert pos>=count*32 and state.find(marker,pos+1)==-1
for i in range(count):
    print(" ".join(f"{v:08x}" for v in struct.unpack_from("<8I",state,pos-count*32+i*32)))
`;
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const j=bin=>process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin",bin):bin;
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
      int p=${SINK}+32*i;
      for(int k=0;k<8;k++)System.out.printf(k==7?"%08x%n":"%08x ",g.rw(p+4*k));
    }
  }
}
`);
  run(j("javac"),["-J-Xmx380m","-J-XX:ActiveProcessorCount=2","--release","8","-d",classes,...src(gen),...src(path.join(repo,"java/src/com/gba2apk/game")),probe]);
  const output=parse(run(j("java"),["-Xmx96m","-cp",classes,"com.gba2apk.game.Probe"]));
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
  for(const [i,row] of other.rows.entries()){
    if(row.mutate){
      assert.deepEqual(base.stock[i].slice(6),[0x80000000,0],"original 0 + UINT_MAX leaves no carry");
      assert.deepEqual(other.stock[i].slice(6),[0x60000000,3],"the one-bit carry seed changes NZC and branch consumers");
      assert.equal(base.stock[i][0],0xffffffff);assert.equal(other.stock[i][0],0);
      assert.deepEqual(other.stock[i].slice(1,6),base.stock[i].slice(1,6));
    }else assert.deepEqual(other.stock[i],base.stock[i],"mutation leaked at "+i);
  }
  console.log("PASS "+base.rows.length+" cold Thumb ADC/SBC cases, "+base.rows.length*8+
    " words per engine; pinned mGBA = detached Java = independent carry model; isolated CPSR.C seed mutation");
}finally{fs.rmSync(dir,{recursive:true,force:true});}

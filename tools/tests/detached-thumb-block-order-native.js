"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process");
assert.ok(process.argv.length===3,
  "usage: node detached-thumb-block-order-native.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]);
const repo=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-thumb-block-native-"));
const ROM=0x08000000,SINK=0x02004000,MARK=0x6acc9875;
// Each Thumb witness executes LDMIA/STMIA with a single low-register list,
// then returns to ARM for observation. Real RAM is initially fenced.
// Two distinct models keep the known stock STMIA discrepancy explicit:
// Java stores the updated base after earlier transfers; this pinned mGBA
// passes the original register file to storeMultiple before writeback.
// For the ARM7TDMI writeback rule and exact cited revision, see
// java/tests/holdout/THUMB-MULTIPLE-WRITEBACK.md. See src/arm/isa-thumb.c
// and src/gba/memory.c for the distinct implementation at the pin below.
// This is an architectural state witness, not a timing or silicon proof.
function build(file,rel,mutant){
  const cart=Buffer.alloc(0x40100),rows=[],stride=0x110,base=0x200+rel;
  const w=(p,n)=>cart.writeUInt32LE(n>>>0,p),h=(p,n)=>cart.writeUInt16LE(n,p);
  const branch=(p,d)=>w(p,0xea000000|(((d-p-8)>>2)&0xffffff));
  const load=(p,r,d)=>w(p,0xe59f0000|(r<<12)|(d-p-8));
  branch(0,0xc0);cart[0xb2]=0x96;w(0xc0,0xe321f0df);branch(0xc4,base);
  const plans=[[1,[0,3,5]],[0,[0,3,5]],[5,[0,3,5]],[3,[0,3,5]]];
  for(const region of [0x02007000,0x03006040])for(const lane of [0,1,2,3])
  for(const dataIn of [false,true])for(const [rn,regs] of plans){
    const i=rows.length,p=base+stride*i,pool=p+0xc0,t=p+0x60+(i%2)*2,q=p+0x6c;
    const label=[region.toString(16),lane,dataIn?"LDMIA":"STMIA",rn].join("/");
    const flags=(i&1)?0x90000000:0x60000000;
    const anchor=region+lane, after=anchor+regs.length*4;
    const modify=mutant&&region===0x02007000&&lane===0&&!dataIn&&rn===0;
    const source=[0,1,2,3,4,5].map(r=>0x3eb00000+r*0x123460+i);
    source[rn]=anchor;
    const initial=[0x91aadd33,0xa2bbee44,0xb3ccff55,0xc4dd0066,0xd5ee1177];
    const wantRegs=source.slice(),wantRam=initial.slice(),stockRam=initial.slice();
    if(!modify) {
      if(dataIn){
        regs.forEach((r,k)=>wantRegs[r]=initial[k+1]);
        if(!regs.includes(rn))wantRegs[rn]=after;
      }else{
        regs.forEach((r,k)=>{
          wantRam[k+1]=r===rn&&k>0?after:source[r];
          stockRam[k+1]=source[r];
        });
        wantRegs[rn]=after;
      }
    }
    rows.push({want:[...wantRegs,flags,...wantRam],stock:[...wantRegs,flags,...stockRam],label,modify});
    const literals=[...source.map((n,r)=>[r,n]),[6,flags],[7,SINK+48*i],
      [8,region],[9,ROM+q],[10,ROM+t+1],...initial.map((n,k)=>[11,n])];
    let pos=p;
    for(let j=0;j<literals.length;j++){
      const [r,n]=literals[j];
      load(pos,r,pool+4*j);w(pool+4*j,n);pos+=4;
      if(j>=11){w(pos,(j===11?0xe508b004:0xe588b000+4*(j-12)));pos+=4;}
    }
    w(pos,0xe128f006);w(pos+4,0xe12fff1a);
    h(t,modify?0x46c0:0xc000|(+dataIn<<11)|(rn<<8)|regs.reduce((m,r)=>m|(1<<r),0));
    h(t+2,0x4748);
    pos=q;
    const emit=n=>{w(pos,n);pos+=4;};
    for(let r=0;r<6;r++)emit(0xe5870000|(r<<12)|4*r);
    emit(0xe10f6000);emit(0xe206620f);emit(0xe5876018);
    for(let k=0;k<5;k++){emit(k===0?0xe518b004:0xe598b000+4*(k-1));emit(0xe587b000+4*(k+7));}
    branch(pos,p+stride);
  }
  const tail=base+stride*rows.length,end=tail+12;
  load(tail,0,end+4);load(tail+4,7,end+8);w(tail+8,0xe5870000);
  w(end+4,MARK);w(end+8,SINK+48*rows.length);branch(end,end);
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
assert pos>=count*48 and state.find(marker,pos+1)==-1
for i in range(count):
    print(" ".join(f"{v:08x}" for v in struct.unpack_from("<12I",state,pos-count*48+i*48)))
`;
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const j=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const parse=s=>s.trim().split("\n").map(r=>r.split(" ").map(v=>Number.parseInt(v,16)));
function trial(rel,mutant){
  const cwd=fs.mkdtempSync(path.join(dir,"trial-")),cart=path.join(cwd,"fixture.gba");
  const gen=path.join(cwd,"gen"),classes=path.join(cwd,"classes"),probe=path.join(cwd,"Probe.java");
  const {rows,done}=build(cart,rel,mutant),run=(bin,args)=>execFileSync(bin,args,{cwd,encoding:"utf8",timeout:120000});
  const oracleRows=lib=>parse(run("python3",["-c",native,
    path.join(repo,"tools/tests/dma-writeonly-openbus-oracle.py"),lib,cart,rows.length,MARK]));
  const stock=oracleRows(oracle);
  run(process.execPath,[path.join(repo,"tools/recompiler.js"),cart,"1152","--java-dir",gen,"--no-cartridge","--audit",
    path.join(cwd,"audit.json"),"--profile",path.join(repo,"tools/profile-empty.json")]);
  fs.unlinkSync(cart);
  fs.writeFileSync(probe,`
package com.gba2apk.game;
final class Probe {
  public static void main(String[] argv){
    if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge required");
    Game g=new Game(new byte[0]);
    g.stepFrame(600000);
    if(g.R[15]!=${done}||(g.CPSR&32)!=0||g.rw(${SINK+48*rows.length})!=${MARK})
      throw new AssertionError("terminal ARM loop not reached");
    for(int i=0;i<${rows.length};i++){
      int p=${SINK}+48*i;
      for(int k=0;k<12;k++)System.out.printf(k==11?"%08x%n":"%08x ",g.rw(p+4*k));
    }
  }
}
`);
  run(j,["-Xmx380m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
    "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(repo,"java/src/com/gba2apk/game")),probe]);
  const output=parse(run(j,["-Xmx96m","-cp",classes,"com.gba2apk.game.Probe"]));
  assert.equal(stock.length,rows.length);assert.equal(output.length,rows.length);
  for(const [i,{want,stock:oracleExpected,label}] of rows.entries()){
    assert.deepEqual(stock[i],oracleExpected,"stock "+label);
    assert.deepEqual(output[i],want,"detached "+label);
  }
  const audit=JSON.parse(fs.readFileSync(path.join(cwd,"audit.json"),"utf8"));
  assert.equal(audit.budgetReached,false);
  assert.equal(audit.coverage.missingRoutes.routes,0);
  return {rows,stock};
}
try {
  let cases=0,disagreements=0,base;
  for(const rel of [0,0x35c]){
    const result=trial(rel,false),{rows,stock}=result;
    if(rel===0x35c)base=result;
    cases+=rows.length;
    disagreements+=rows.filter(({want},i)=>want.some((val,k)=>val!==stock[i][k])).length;
    console.log("PASS "+rows.length+" Thumb multiple-transfer vectors at "+rel.toString(16));
  }
  const other=trial(0x35c,true);
  assert.equal(other.rows.filter(r=>r.modify).length,1);
  for(const [i,row] of other.rows.entries()){
    if(row.modify){
      assert.notDeepEqual(base.stock[i],other.stock[i],"mutation missed");
      assert.equal(base.stock[i][8],0x02007000);
      assert.equal(other.stock[i][8],0xa2bbee44);
    }else assert.deepEqual(other.stock[i],base.stock[i],"mutation leaked at "+i);
  }
  assert.equal(disagreements,32);
  console.log("PASS "+cases+" architectural vectors; "+disagreements+" exact stock STMIA later-base differences; 1 mutation");
}finally{fs.rmSync(dir,{recursive:true,force:true});}

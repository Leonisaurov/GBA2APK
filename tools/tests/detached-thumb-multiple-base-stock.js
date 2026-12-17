"use strict";
// Cold Thumb LDMIA across physical WRAM wrap: aligned word beats but
// unaligned writeback, sparse lists and loaded-base precedence. All cart instructions are authored here.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process");
assert.equal(process.argv.length,3,"usage: node detached-thumb-multiple-base-stock.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]),repo=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-thumb-multiple-base-"));
const ROM=0x08000000,SINK=0x02004000,MARK=0x632aa8e5,WORDS=20,ROW=4*WORDS;
const regs=Array.from({length:8},(_,i)=>i);
const LEFT=0x74a5bc01,RIGHT=0x08e2fac1;
function build(file,layout,mutation){
  const cart=Buffer.alloc(0x40100),rows=[];
  const start=[0x200,0xa04][layout],stride=[0x140,0x144][layout];
  // Both cold executions touch both WRAM spaces, via primary then mirror.
  const regions=layout?[0x0207fff8,0x0300fffc]:[0x0203fffc,0x03007ff8];
  const w=(p,n)=>cart.writeUInt32LE(n>>>0,p),h=(p,n)=>cart.writeUInt16LE(n,p);
  const branch=(p,d)=>w(p,0xea000000|(((d-p-8)>>2)&0xffffff));
  const load=(p,r,d)=>{
    assert(d-p-8>=0&&d-p-8<4096);
    w(p,0xe59f0000|(r<<12)|(d-p-8));
  };
  branch(0,0xc0);cart[0xb2]=0x96;w(0xc0,0xe321f0df);branch(0xc4,start);
  for(const region of regions)for(const rb of regs)for(const lane of [0,1,2,3]){
    const bit=1<<rb,other=1<<((rb+3)&7);
    const masks=new Set([bit,other|1<<((rb+5)&7),bit|other,bit|0x81,255]);
    for(const mask of masks){
      const i=rows.length,p=start+i*stride,pool=p+stride-96;
      const t=p+0x94+((i&1)*2),ret=p+0x9c;
      const changed=mutation&&region===regions[0]&&rb===3&&lane===3&&mask===0x89;
      const actualMask=changed?mask^bit:mask;
      const list=regs.filter(r=>actualMask&(1<<r)), base=region+lane;
      const input=regs.map(r=>(0xb3561920+0x01020409*r+0x37*i)>>>0);
      input[rb]=base;
      const memory=regs.map(r=>(0x91472309+0x0201050b*r+0x53*i)>>>0);
      const flags=[0x90000000,0x60000000,0x50000000,0xa0000000][(i+lane)&3];
      const expected=input.slice();
      if(!(actualMask&bit))expected[rb]=base+4*list.length;
      list.forEach((r,k)=>{expected[r]=memory[k];});
      rows.push({want:[...expected,flags+0xdf,LEFT,...memory,RIGHT,region],
        label:[layout,region.toString(16),rb,lane,mask.toString(16)].join("/"),changed});
      let q=p,k=0;
      const emit=n=>{w(q,n);q+=4;};
      const lit=(r,v)=>{load(q,r,pool+4*k);w(pool+4*k++,v);q+=4;};
      lit(11,region);lit(0,LEFT);emit(0xe50b0004);lit(0,RIGHT);emit(0xe58b0020);
      memory.forEach((v,j)=>{lit(0,v);emit(0xe58b0000+4*j);});
      input.forEach((v,r)=>lit(r,v));
      lit(8,SINK+ROW*i);lit(9,ROM+t+1);lit(12,ROM+ret);lit(10,flags);
      emit(0xe128f00a);emit(0xe12fff19);assert(q<=t);
      h(t,0xc800|(rb<<8)|actualMask);h(t+2,0x4760);
      q=ret;
      emit(0xe88800ff); // Store r0-r7 before overwriting them to take the memory receipt.
      emit(0xe10f0000);emit(0xe5880020);
      emit(0xe51b0004);emit(0xe5880024);
      emit(0xe89b00ff);emit(0xe288a028);emit(0xe88a00ff);
      emit(0xe59b0020);emit(0xe5880048);emit(0xe588b04c);
      assert(q+4<=pool);branch(q,p+stride);
      assert(pool+4*k<=p+stride);
    }
  }
  const tail=start+stride*rows.length,end=tail+12;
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
count,width=int(sys.argv[4]),int(sys.argv[5])
marker=struct.pack("<I",int(sys.argv[6]))
pos=state.find(marker,0x1000)
assert pos>=count*width*4 and state.find(marker,pos+4)==-1
for i in range(count):
    print(" ".join(f"{v:08x}" for v in struct.unpack_from(f"<{width}I",state,pos-count*width*4+i*width*4)))
`;
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const java=bin=>process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin",bin):bin;
const parse=s=>s.trim().split("\n").map(r=>r.split(" ").map(v=>Number.parseInt(v,16)));
function trial(layout,mutation){
  const cwd=fs.mkdtempSync(path.join(dir,"trial-")),cart=path.join(cwd,"fixture.gba");
  const gen=path.join(cwd,"gen"),classes=path.join(cwd,"classes"),probe=path.join(cwd,"Probe.java");
  const {rows,done}=build(cart,layout,mutation),run=(bin,args)=>execFileSync(bin,args,{
    cwd,encoding:"utf8",timeout:120000,maxBuffer:4<<20
  });
  const stock=parse(run("python3",["-c",native,path.join(repo,"tools/tests/dma-writeonly-openbus-oracle.py"),
    oracle,cart,rows.length,WORDS,MARK]));
  run(process.execPath,[path.join(repo,"tools/recompiler.js"),cart,"4096","--java-dir",gen,"--no-cartridge",
    "--audit",path.join(cwd,"audit.json"),"--profile",path.join(repo,"tools/profile-empty.json")]);
  const audit=JSON.parse(fs.readFileSync(path.join(cwd,"audit.json"),"utf8"));
  assert.equal(audit.budgetReached,false,"fixture exhausts the translation budget");
  assert.equal(audit.coverage.missingRoutes.routes,0,"cold fixture has unresolved control flow");
  fs.unlinkSync(cart);
  fs.writeFileSync(probe,`
package com.gba2apk.game;
final class Probe {
  public static void main(String[] args){
    if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge required");
    Game g=new Game(new byte[0]);
    g.stepFrame(600000);
    if(g.R[15]!=${done}||(g.CPSR&32)!=0||g.rw(${SINK+ROW*rows.length})!=${MARK})
      throw new AssertionError("terminal ARM loop not reached");
    for(int i=0;i<${rows.length};i++){
      int p=${SINK}+${ROW}*i;
      for(int k=0;k<${WORDS};k++)System.out.printf(k==${WORDS-1}?"%08x%n":"%08x ",g.rw(p+4*k));
    }
  }
}
`);
  run(java("javac"),["-J-Xmx380m","-J-XX:ActiveProcessorCount=2","--release","8","-d",classes,
    ...src(gen),...src(path.join(repo,"java/src/com/gba2apk/game")),probe]);
  const output=parse(run(java("java"),["-Xmx96m","-cp",classes,"com.gba2apk.game.Probe"]));
  assert.equal(stock.length,rows.length);assert.equal(output.length,rows.length);
  for(let i=0;i<rows.length;i++){
    const {want,label}=rows[i];
    assert.deepEqual(stock[i],want,"stock "+label);
    assert.deepEqual(output[i],want,"detached "+label);
  }
  return {rows,stock};
}
try {
  const base=trial(0,false),relocated=trial(1,false),mutant=trial(1,true);
  assert.equal(base.rows.length,relocated.rows.length);
  assert.equal(mutant.rows.filter(r=>r.changed).length,1);
  for(const [i,row] of mutant.rows.entries()){
    const affected=mutant.stock[i].map((v,k)=>v===relocated.stock[i][k]?-1:k).filter(k=>k>=0);
    assert.deepEqual(affected,row.changed?[3,7]:[],"mutation scope "+row.label);
  }
  const cases=base.rows.length+relocated.rows.length;
  console.log(`PASS ${cases} cold Thumb LDMIA across WRAM mirrors at all eight bases and four lanes, ${cases*WORDS} words per engine; stock mGBA = detached Java = address/list model; isolated LDM mask mutation`);
} finally {
  fs.rmSync(dir,{recursive:true,force:true});
}

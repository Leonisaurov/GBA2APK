"use strict";
// Cold original ARM MSR/MRS witness. No software exception, private BIOS,
// per-title profile, or assumptions about uninitialized mode banks.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process");
assert.equal(process.argv.length,3,"usage: node detached-arm-status-banks-stock.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]), repo=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-arm-status-banks-"));
const ROM=0x08000000,SINK=0x02004000,MARK=0x6acc9875,ROW=36;
function build(file,mutant){
  const cart=Buffer.alloc(0x40100),rows=[],stride=0x240;
  const w=(p,n)=>cart.writeUInt32LE(n>>>0,p);
  const branch=(p,d)=>w(p,0xea000000|(((d-p-8)>>2)&0xffffff));
  branch(0,0xc0);cart[0xb2]=0x96;w(0xc0,0xe321f0df);branch(0xc4,0x200);
  let previous=0, count=0;
  for(const origin of [0x200,0x1800])for(const mode of [0x11,0x12,0x13,0x17,0x1b]){
    const base=origin+stride*([0x11,0x12,0x13,0x17,0x1b].indexOf(mode));
    let pc=base,pool=base+0x180;
    if(previous)branch(previous,base);
    const emit=n=>{w(pc,n);pc+=4;};
    const load=(reg,n)=>{emit(0xe59f0000|(reg<<12)|(pool-pc-8));w(pool,n);pool+=4;};
    const cpsr=0xa0000000,masked=0xc0|mode,sys=0xdf;
    const chosen=mutant&&origin===0x1800&&mode===0x12;
    const bankS=Array.from({length:7},(_,i)=>0x108f0000+count*0x100+i*0x10101);
    const bankX=Array.from({length:7},(_,i)=>0xb4090000+count*0x300+i*0x11111);
    const flags=chosen?0x50000000:0x40000000, firstSaved=flags+0xf3, secondSaved=flags+0xd2;
    count++;
    const modeSwitch=m=>emit(0xe321f000|m);
    const snap=(label,physical,psr,saved,change=false)=>{
      load(7,SINK+ROW*rows.length);
      emit(0xe10f0000); // MRS r0,CPSR
      emit(saved===null?0xe3a01000:0xe14f1000); // MRS r1,SPSR in valid exception modes only
      for(let i=0;i<7;i++)emit(0xe5870000|((i+8)<<12)|4*i);
      emit(0xe587001c);emit(0xe5871020);
      rows.push({label:origin.toString(16)+"/"+mode.toString(16)+"/"+label,
        want:[...physical,psr,saved??0],mutate:change});
    };
    modeSwitch(sys);load(4,cpsr);emit(0xe128f004);
    bankS.forEach((v,i)=>load(i+8,v));
    modeSwitch(masked);
    bankX.forEach((v,i)=>load(i+8,v));
    load(4,0x900000f3);emit(0xe169f004); // MSR SPSR_cf,r4
    load(4,flags);emit(0xe168f004);     // MSR SPSR_f,r4, retain mode + T/I/F
    snap("savedF",bankX,cpsr+masked,firstSaved,chosen);
    load(4,0xd2);emit(0xe161f004);       // MSR SPSR_c,r4, retain NZCV
    snap("savedC",bankX,cpsr+masked,secondSaved,chosen);
    modeSwitch(sys);
    // R8..R12 are shared among all modes except FIQ; R13/R14 are private.
    snap("system",mode===0x11?bankS:[...bankX.slice(0,5),...bankS.slice(5)],cpsr+sys,null);
    modeSwitch(masked);
    snap("return",bankX,cpsr+masked,secondSaved,chosen);
    modeSwitch(sys);
    assert(pc<=base+0x180-4&&pool<=base+stride);
    previous=pc;
  }
  const tail=previous+4,end=tail+12;
  branch(previous,tail);
  w(tail,0xe59f0008);w(tail+4,0xe59f7008);w(tail+8,0xe5870000);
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
assert pos>=count*36 and state.find(marker,pos+1)==-1
for i in range(count):
    print(" ".join(f"{v:08x}" for v in struct.unpack_from("<9I",state,pos-count*36+i*36)))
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
      int p=${SINK}+36*i;
      for(int k=0;k<9;k++)System.out.printf(k==8?"%08x%n":"%08x ",g.rw(p+4*k));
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
  assert.equal(other.rows.filter(r=>r.mutate).length,3);
  for(let i=0;i<other.rows.length;i++){
    if(other.rows[i].mutate)assert.notDeepEqual(other.stock[i],base.stock[i],"mutation invisible at "+i);
    else assert.deepEqual(other.stock[i],base.stock[i],"mutation leaked at "+i);
  }
  console.log("PASS 40 cold ARM mode-bank and SPSR observations, 360 words per engine; stock mGBA = detached Java = exact model; one isolated flags mutation");
}finally{fs.rmSync(dir,{recursive:true,force:true});}

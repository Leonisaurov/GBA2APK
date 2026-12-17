"use strict";
// Cold Thumb PC-relative ADR and literal LDR. Isolate the aligned PC+4 base.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process");
assert.equal(process.argv.length,3,"usage: node detached-thumb-aligned-literal-stock.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]), repo=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-thumb-aligned-literal-"));
const ROM=0x08000000,SINK=0x02004000,MARK=0x6acc9875,ROW=12;
function build(file,mutant){
  const cart=Buffer.alloc(0x40100),rows=[],stride=0x500;
  const w=(p,n)=>cart.writeUInt32LE(n>>>0,p),h=(p,n)=>cart.writeUInt16LE(n,p);
  const branch=(p,d)=>w(p,0xea000000|(((d-p-8)>>2)&0xffffff));
  const load=(p,r,d)=>w(p,0xe59f0000|(r<<12)|(d-p-8));
  branch(0,0xc0);cart[0xb2]=0x96;w(0xc0,0xe321f0df);branch(0xc4,0x200);
  for(const phase of [0,2])for(const adr of [false,true])for(const highReg of [false,true])
  for(const off of [0,1,0x3f,0x80,0xfe,0xff]){
    const i=rows.length,p=0x200+i*stride,t=p+0x60+phase,q=p+0x30,pool=p+0x48;
    const flags=highReg?0xb0000000:0x40000000;
    const rd=highReg?7:0;
    const modify=mutant&&phase===2&&!adr&&highReg&&off===0xfe;
    const index=off+Number(modify),base=(t+4)&~3,addr=base+index*4;
    // At phase 2, LDR #0 reads the BX encoding as the low literal halfword.
    const raw=(0xc1f08a64^(i*0x105123))>>>0;
    const value=phase===2&&off===0?((raw&0xffff0000)|0x4760)>>>0:raw,alternate=(value^0x3590e0a3)>>>0;
    if(!adr){w(base+off*4,value);if(modify)w(addr,alternate);}
    const expected=adr?ROM+addr:modify?alternate:value;
    const sentinel=0x69a81be2;
    rows.push({want:[rd===0?expected:sentinel,rd===7?expected:sentinel,flags],
      label:[phase,adr,highReg,off].join("/"),mutate:modify});
    [[0,sentinel],[7,sentinel],[4,flags],[6,ROM+t+1],[9,SINK+ROW*i],[12,ROM+q]]
      .forEach(([reg,n],k)=>{load(p+4*k,reg,pool+4*k);w(pool+4*k,n);});
    w(p+24,0xe128f004);w(p+28,0xe12fff16); // MSR CPSR_f,r4; BX r6
    h(t,(adr?0xa000:0x4800)|(rd<<8)|index);
    h(t+2,0x4760); // BX r12
    [0xe5890000,0xe5897004,0xe10f4000,0xe204420f,0xe5894008].forEach((n,k)=>w(q+4*k,n));
    branch(q+20,p+stride);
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
try{
  const base=trial(false),other=trial(true);
  assert.equal(other.rows.filter(r=>r.mutate).length,1);
  for(let i=0;i<other.rows.length;i++){
    if(other.rows[i].mutate){
      assert.notEqual(other.stock[i][1],base.stock[i][1],"adjacent-pool mutation invisible");
      assert.equal(other.stock[i][0],base.stock[i][0]);
      assert.equal(other.stock[i][2],base.stock[i][2]);
    }else assert.deepEqual(other.stock[i],base.stock[i],"mutation leaked at "+i);
  }
  console.log("PASS 48 cold Thumb ADR/literal LDR cases, 144 words per engine; pinned mGBA = detached Java = aligned PC+4 model; isolated neighboring literal mutation");
}finally{fs.rmSync(dir,{recursive:true,force:true});}

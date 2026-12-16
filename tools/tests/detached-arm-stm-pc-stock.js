"use strict";
// Cold A32 multiple store of r15 as data: check ordering and pipeline PC+12.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process");
assert.equal(process.argv.length,3,"usage: node detached-arm-stm-pc-stock.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]), repo=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-arm-stm-pc-"));
const ROM=0x08000000,SINK=0x02004000,MARK=0x6acc9875,ROW=32;
const OLD=0x786bfd21, LEFT=0xb817a098, RIGHT=0x09fa33bf;
function build(file,mutant,start,stride){
  const cart=Buffer.alloc(0x40100),rows=[];
  const w=(p,n)=>cart.writeUInt32LE(n>>>0,p);
  const branch=(p,d)=>w(p,0xea000000|(((d-p-8)>>2)&0xffffff));
  const load=(p,r,d)=>w(p,0xe59f0000|(r<<12)|(d-p-8));
  branch(0,0xc0);cart[0xb2]=0x96;w(0xc0,0xe321f0df);branch(0xc4,start);
  for(const region of [0x02002000,0x03002000])for(const before of [0,1])
  for(const up of [0,1])for(const writeback of [0,1])for(const passes of [0,1]){
    const i=rows.length,p=start+i*stride,pool=p+0xa0;
    const modify=mutant&&region===0x03002000&&before&&up&&writeback&&passes;
    const f=0xa0000000+passes*0x40000000;
    // Three registers always store low to high, irrespective of U.
    const base=region-(up?(before?4:0):(before?-12:-8));
    let q=p,k=0;
    const emit=n=>{w(q,n);q+=4;};
    const literal=(reg,n)=>{load(q,reg,pool+4*k);w(pool+4*k++,n);q+=4;};
    [[3,region],[4,base],[5,LEFT],[8,RIGHT],[7,SINK+ROW*i],[9,f],[10,OLD],[11,0x11223344]]
      .forEach(([reg,n])=>literal(reg,n));
    [0xe503a004,0xe583a000,0xe583a004,0xe583a008,0xe583a00c,0xe128f009].forEach(emit);
    const pc=modify?0x11223344:ROM+q+12;
    emit(0x08040120|(before<<24)|(up<<23)|(writeback<<21)|(1<<(modify?11:15)));
    rows.push({want:[passes&&writeback?base+(up?12:-12):base,passes?LEFT:OLD,
      passes?RIGHT:OLD,passes?pc:OLD,f+0xdf,OLD,OLD,region],
      label:[region.toString(16),before,up,writeback,passes].join("/"),mutate:modify});
    [0xe10f9000,0xe5930000,0xe5931004,0xe5932008,0xe5135004,0xe593800c,
      0xe5874000,0xe5870004,0xe5871008,0xe587200c,
      0xe5879010,0xe5875014,0xe5878018,0xe587301c].forEach(emit);
    assert(q<pool);branch(q,p+stride);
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
count=int(sys.argv[4]);marker=struct.pack("<I",int(sys.argv[5]))
pos=state.find(marker,0x1000)
assert pos>=count*32 and state.find(marker,pos+1)==-1
for i in range(count):
    print(" ".join(f"{v:08x}" for v in struct.unpack_from("<8I",state,pos-count*32+i*32)))
`;
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const j=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const parse=s=>s.trim().split("\n").map(r=>r.split(" ").map(v=>Number.parseInt(v,16)));
function trial(mutant,start=0x200,stride=0x100){
  const cwd=fs.mkdtempSync(path.join(dir,"trial-")),cart=path.join(cwd,"fixture.gba");
  const gen=path.join(cwd,"gen"),classes=path.join(cwd,"classes"),probe=path.join(cwd,"Probe.java");
  const {rows,done}=build(cart,mutant,start,stride),run=(bin,args)=>execFileSync(bin,args,{cwd,encoding:"utf8",timeout:120000});
  const stock=parse(run("python3",["-c",native,path.join(repo,"tools/tests/dma-writeonly-openbus-oracle.py"),oracle,cart,rows.length,MARK]));
  run(process.execPath,[path.join(repo,"tools/recompiler.js"),cart,"512","--java-dir",gen,"--no-cartridge","--audit",
    path.join(cwd,"audit.json"),"--profile",path.join(repo,"tools/profile-empty.json")]);
  const audit=JSON.parse(fs.readFileSync(path.join(cwd,"audit.json"),"utf8"));
  assert.equal(audit.coverage.missingRoutes.routes,0,"cold fixture has unresolved control flow");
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
  const base=trial(false),relocated=trial(false,0xa04,0x104),other=trial(true);
  for(let i=0;i<base.rows.length;i++){
    const expected=base.stock[i].slice();
    if(i&1)expected[3]+=0x804+4*i; // Only the stored PC moves.
    assert.deepEqual(relocated.stock[i],expected,"unexpected relocation effect: "+i);
  }
  assert.equal(other.rows.filter(r=>r.mutate).length,1);
  for(let i=0;i<other.rows.length;i++){
    if(other.rows[i].mutate){
      const expected=base.stock[i].slice();expected[3]=0x11223344;
      assert.deepEqual(other.stock[i],expected,"unrelated mutation effect");
      assert.notEqual(other.stock[i][3],base.stock[i][3],"mutation invisible at "+i);
    }
    else assert.deepEqual(other.stock[i],base.stock[i],"mutation leaked at "+i);
  }
  console.log("PASS 64 cold A32 STM PC transfers across two layouts, 512 words per engine; stock mGBA = detached Java = pipeline and address model; isolated register-list mutation");
}finally{fs.rmSync(dir,{recursive:true,force:true});}

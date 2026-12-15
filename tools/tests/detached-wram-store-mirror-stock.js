"use strict";
// Cold mirrored WRAM stores: decode the mirror, preserve untouched lanes, and align the store width.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process");
assert.equal(process.argv.length,3,"usage: node detached-wram-store-mirror-stock.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]),repo=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-wram-store-mirror-"));
const ROM=0x08000000,SINK=0x02004000,MARK=0x47d5ea93,ROW=32,FLAGS=0xa00000df;
const PATTERN=0x4173a5fe,LEFT=0xb817a098,RIGHT=0x09fa33bf,DATA=0x9c286574;
function build(file,mutant){
  // Size above 256 KiB keeps stock mGBA out of its small-ROM multiboot path.
  const cart=Buffer.alloc(0x40100),rows=[],stride=0xc0;
  const w=(p,n)=>cart.writeUInt32LE(n>>>0,p),h=(p,n)=>cart.writeUInt16LE(n,p);
  const b=(p,d)=>w(p,0xea000000|(((d-p-8)>>2)&0xffffff));
  const load=(p,r,d)=>w(p,0xe59f0000|(r<<12)|(d-p-8));
  b(0,0xc0);cart[0xb2]=0x96;w(0xc0,0xe321f0df);b(0xc4,0x200);
  for(const [region,mirrors] of [[0x02002000,[0,0x00040000,0x00fc0000]],
                                 [0x03002000,[0,0x00008000,0x00ff8000]]])
  for(const mirror of mirrors)for(const thumb of [false,true])
  for(const width of [1,2,4])for(const lane of [0,1,2,3]){
    const i=rows.length,p=0x200+i*stride,pool=p+0x90,t=p+0x78;
    const modify=mutant&&region===0x03002000&&mirror===0x00ff8000&&thumb&&width===2&&lane===3;
    const size=modify?1:width,addr=region+mirror+lane;
    let q=p,k=0;
    const emit=n=>{w(q,n);q+=4;};
    const literal=(r,n)=>{load(q,r,pool+4*k);w(pool+4*k++,n);q+=4;};
    [[3,addr],[4,region],[5,PATTERN],[6,LEFT],[8,RIGHT],
      [7,SINK+ROW*i],[9,FLAGS],[2,0],[0,DATA]].forEach(([r,n])=>literal(r,n));
    [0xe5845000,0xe5046004,0xe5848004,0xe128f009].forEach(emit);
    if(thumb){
      literal(11,ROM+t+1);
      literal(12,ROM+q+8);
      emit(0xe12fff1b);
      h(t,{1:0x5498,2:0x5298,4:0x5098}[size]);h(t+2,0x4760);
    }else emit({1:0xe5c30000,2:0xe1c300b0,4:0xe5830000}[size]);
    const original=Buffer.alloc(4),input=Buffer.alloc(4);
    original.writeUInt32LE(PATTERN);input.writeUInt32LE(DATA);
    input.copy(original,lane&~(size-1),0,size);
    rows.push({want:[original.readUInt32LE(),addr,FLAGS,DATA,LEFT,RIGHT,region,0],
      label:[region.toString(16),mirror.toString(16),thumb,width,lane].join("/"),mutate:modify});
    [0xe10f9000,0xe587000c,0xe5873004,0xe5879008,0xe5940000,0xe5141004,
      0xe5942004,0xe5870000,0xe5871010,0xe5872014,0xe5874018,0xe3a00000,0xe587001c].forEach(emit);
    assert(q<t);b(q,p+stride);
  }
  const tail=0x200+stride*rows.length,end=tail+12;
  load(tail,0,end+4);load(tail+4,7,end+8);w(tail+8,0xe5870000);
  w(end+4,MARK);w(end+8,SINK+ROW*rows.length);b(end,end);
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
  const base=trial(false),other=trial(true);
  assert.equal(other.rows.filter(r=>r.mutate).length,1);
  for(let i=0;i<other.rows.length;i++){
    if(other.rows[i].mutate)assert.notDeepEqual(other.stock[i],base.stock[i],"mutation invisible at "+i);
    else assert.deepEqual(other.stock[i],base.stock[i],"mutation leaked at "+i);
  }
  console.log("PASS 144 cold ARM/Thumb WRAM mirrored store cases, 1152 words per engine; stock mGBA = detached Java = byte-lane model; isolated opcode mutation");
}finally{fs.rmSync(dir,{recursive:true,force:true});}

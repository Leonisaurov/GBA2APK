"use strict";
// Cold authored ARM shifted register offsets, independent addressing and byte oracle.
// No MSR state shortcut, private BIOS, timing claim, or captured ROM profile.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process");
assert.equal(process.argv.length,3,"usage: node detached-arm-index-transfer-stock.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]), repo=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-arm-index-transfer-"));
const ROM=0x08000000,SINK=0x02004000,MARK=0x6acc9875;
const OLD=0x9180a51f,INPUT=0xfa40ca03,LEFT=0xa12bfb44,RIGHT=0x8174a099;
const shifts=[
  ["LSL",0,2,1,0,4],["LSR32",1,0,0xffffffff,1,0],
  ["ASR32",2,0,0x80000000,0,0xffffffff],["ROR",3,4,32,1,2],
  ["RRX C=0",3,0,5,0,2],["RRX C=1",3,0,5,1,0x80000002],
];
function build(file,mutant){
  const cart=Buffer.alloc(0x40100),rows=[],stride=0xc0;
  const w=(p,n)=>cart.writeUInt32LE(n>>>0,p);
  const branch=(p,d)=>w(p,0xea000000|(((d-p-8)>>2)&0xffffff));
  const loadLiteral=(p,r,d)=>w(p,0xe59f0000|(r<<12)|(d-p-8));
  branch(0,0xc0);cart[0xb2]=0x96;w(0xc0,0xe321f0df);branch(0xc4,0x200);
  for(const region of [0x02002000,0x03002000])
  for(const [name,shift,amount,input,carry,off] of shifts)
  for(const [plan,[pre,up,byte,wb,load,condition,z]] of [
    [1,1,0,0,1,14,0], [1,0,1,1,1,0,1], [0,1,0,0,0,1,0], [0,0,1,0,0,0,0],
  ].entries()){
    const i=rows.length,p=0x200+i*stride,pool=p+0x90,addr=region+plan;
    const modify=mutant&&region===0x03002000&&name==="RRX C=1"&&plan===3;
    const cond=modify?14:condition;
    const taken=cond===14||(cond===0?z:!z);
    const delta=up?off:-off,base=pre?(addr-delta)>>>0:addr;
    const flags=0x90000000+(carry?0x20000000:0)+(z?0x40000000:0);
    const expected=Buffer.alloc(4);expected.writeUInt32LE(OLD);
    let result=INPUT;
    if(taken){
      if(load)result=byte?expected[plan]:Buffer.from(Array.from({length:4},(_,k)=>expected[(k+plan)&3])).readUInt32LE();
      else if(byte)expected[plan]=INPUT&255;
      else expected.writeUInt32LE(INPUT);
    }
    rows.push({want:[taken&&(wb||!pre)?(base+delta)>>>0:base,input,result,
      expected.readUInt32LE(),LEFT,RIGHT,flags],label:region.toString(16)+"/"+name+"/"+plan,mutate:modify});
    [[0,base],[1,input],[2,INPUT],[3,region],[4,flags],[5,OLD],[6,LEFT],[8,RIGHT],
      [7,SINK+28*i]].forEach(([r,n],k)=>{loadLiteral(p+4*k,r,pool+4*k);w(pool+4*k,n);});
    const q=p+36;
    const ins=(cond<<28)|0x06002000|(pre<<24)|(up<<23)|(byte<<22)|(wb<<21)|(load<<20)|(amount<<7)|(shift<<5)|1;
    [0xe5835000,0xe5036004,0xe5838004,0xe128f004,ins,
      0xe10f4000,0xe204420f,0xe5935000,0xe5136004,0xe5938004,
      0xe5870000,0xe5871004,0xe5872008,0xe587500c,0xe5876010,0xe5878014,0xe5874018,
    ].forEach((n,k)=>w(q+4*k,n));
    branch(q+68,p+stride);
  }
  const tail=0x200+stride*rows.length,end=tail+12;
  loadLiteral(tail,0,end+4);loadLiteral(tail+4,7,end+8);w(tail+8,0xe5870000);
  w(end+4,MARK);w(end+8,SINK+28*rows.length);branch(end,end);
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
assert pos>=count*28 and state.find(marker,pos+1)==-1
for i in range(count):
    print(" ".join(f"{v:08x}" for v in struct.unpack_from("<7I",state,pos-count*28+i*28)))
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
    if(g.R[15]!=${done}||(g.CPSR&32)!=0||g.rw(${SINK+28*rows.length})!=${MARK})
      throw new AssertionError("terminal ARM loop not reached");
    for(int i=0;i<${rows.length};i++){
      int p=${SINK}+28*i;
      for(int k=0;k<7;k++)System.out.printf(k==6?"%08x%n":"%08x ",g.rw(p+4*k));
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
  console.log("PASS 48 cold ARM shifted-offset transfer cases, 336 words per engine; stock mGBA = detached Java = exact model; isolated predicate mutation");
}finally{fs.rmSync(dir,{recursive:true,force:true});}

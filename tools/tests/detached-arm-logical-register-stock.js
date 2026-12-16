"use strict";
// Cold ARM logical S instructions with register-controlled shifts.
// Rs low byte, carry boundaries, and failed predicates all matter.
// REMAINING_LOGICAL=1 selects EORS, ORRS, MOVS and MVNS instead of the default families.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process");
assert.equal(process.argv.length,3,"usage: node detached-arm-logical-register-stock.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]), repo=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-arm-logical-register-"));
const ROM=0x08000000,SINK=0x02004000,MARK=0x6acc9875,END_MARK=0x395acb17,BEGIN_MARK=0x42ceb199,SPAN_MARK=0xed2938f0,KEEP=0x56d0a1c4,X=0x80000001;
const types=["LSL","LSR","ASR","ROR"];
const remaining=process.env.REMAINING_LOGICAL==="1";
const ops=remaining?[[1,"eors"],[12,"orrs"],[13,"movs"],[15,"mvns"]]:[[8,"tst"],[9,"teq"],[0,"ands"],[14,"bics"]];
const counts=remaining?[0,1,32,33,256]:[0,1,31,32,33,255,256,257,0x80000120,0xffffffff];
const operands=[0x80000001,0x40000001];
function shifted(value,type,raw,oldC){
  const n=raw&255, x=BigInt(value), width=32n, mask=0xffffffffn;
  if(!n)return [value,oldC];
  if(type===0){ // unsigned left shift with an independent 64-bit calculation
    const full=x<<BigInt(n);
    return [Number(full&mask),Number((full>>width)&1n)];
  }
  if(type===1||type===2){
    const signed=type===2?BigInt.asIntN(32,x):x;
    return [Number((signed>>BigInt(n))&mask),Number((signed>>BigInt(n-1))&1n)];
  }
  const w=BigInt(n%32), y=((x>>w)|(x<<(width-w)))&mask;
  return [Number(y),Number((y>>31n)&1n)];
}
function build(file,mutant,start){
  const stride=0x60,rowCount=ops.length*types.length*counts.length*operands.length*4;
  // Stay above the small-image boundary used by the stock cartridge fixture.
  const cart=Buffer.alloc(Math.max(0x40100,start+stride*rowCount+0x100)),rows=[];
  const w=(p,n)=>cart.writeUInt32LE(n>>>0,p);
  const branch=(p,d)=>w(p,0xea000000|(((d-p-8)>>2)&0xffffff));
  const load=(p,r,d)=>w(p,0xe59f0000|(r<<12)|(d-p-8));
  branch(0,0xc0);cart[0xb2]=0x96;w(0xc0,0xe321f0df);branch(0xc4,0x100);
  load(0x100,7,0x120);load(0x104,0,0x124);w(0x108,0xe5870000);
  load(0x10c,0,0x128);w(0x110,0xe5870004);branch(0x114,start);
  w(0x120,SINK-8);w(0x124,BEGIN_MARK);w(0x128,SPAN_MARK);
  for(const [code,op] of ops)
  for(let type=0;type<types.length;type++)
  for(const raw of counts)
  for(const value of operands)
  for(const [cond,z,carry,v] of [[14,0,0,0],[14,1,1,1],[0,1,0,1],[0,0,1,1]]){
    const i=rows.length,p=start+i*stride,pool=p+0x48;
    // Same shifted result and operands, different carry: LSR #register of 33 vs 32.
    const modify=mutant&&op===(remaining?"movs":"tst")&&type===1&&raw===33&&value===operands[0]&&cond===14&&carry===0;
    const actual=modify?32:raw;
    const initial=0x80000000+z*0x40000000+carry*0x20000000+v*0x10000000, doIt=cond===14||z;
    const [operand,c]=shifted(value,type,actual,carry), moved=op!=="tst"&&op!=="teq";
    const result=(op==="teq"||op==="eors"?X^operand:op==="bics"?X&~operand:op==="orrs"?X|operand:op==="movs"?operand:op==="mvns"?~operand:X&operand)>>>0;
    const flags=doIt?(result>>>31)*0x80000000+Number(result===0)*0x40000000+c*0x20000000+v*0x10000000:initial;
    const witness=((flags>>>29)&1)+((flags>>>27)&2);
    rows.push({want:[X,moved&&doIt?result:KEEP,flags,witness],
      label:op+"/"+types[type]+"/"+raw.toString(16)+"/"+value.toString(16)+"/"+cond+"/"+z+"/"+carry,mutate:modify});
    [[0,X],[1,value],[2,KEEP],[4,initial],[5,actual],[7,SINK+16*i]].forEach(([reg,n],j)=>{
      load(p+4*j,reg,pool+4*j);w(pool+4*j,n);
    });
    const instruction=(cond<<28)|0x00100000|(code<<21)|(moved?(2<<12):0)|(5<<8)|(type<<5)|0x11;
    [0xe128f004,instruction,0xe3a03000,0x23a03001,0x63833002,
      0xe10f4000,0xe204420f,0xe5870000,0xe5872004,0xe5874008,0xe587300c,
    ].forEach((n,j)=>w(p+24+4*j,n));
    branch(p+68,p+stride);
  }
  const tail=start+stride*rows.length,end=tail+24;
  load(tail,0,end+4);load(tail+4,7,end+8);w(tail+8,0xe5870000);
  load(tail+12,0,end+12);w(tail+16,0xe5870004);w(tail+20,0xe3a00000);
  w(end+4,MARK);w(end+8,SINK+16*rows.length);w(end+12,END_MARK);branch(end,end);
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
count=int(sys.argv[4]);marker=struct.pack("<II",int(sys.argv[5]),int(sys.argv[6]))
anchor=struct.pack("<II",int(sys.argv[7]),int(sys.argv[8]))
starts=[n for n in range(0x1000,len(state)-count*16-16,4)
        if state[n:n+8]==anchor and state[n+8+count*16:n+16+count*16]==marker]
assert len(starts)==1, f"unique matching guest nonce span: {starts}"
pos=starts[0]+8+count*16
for i in range(count):
    print(" ".join(f"{v:08x}" for v in struct.unpack_from("<4I",state,pos-count*16+i*16)))
`;
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const j=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const parse=s=>s.trim().split("\n").map(r=>r.split(" ").map(v=>Number.parseInt(v,16)));
function trial(mutant,start=0x200){
  const cwd=fs.mkdtempSync(path.join(dir,"trial-")),cart=path.join(cwd,"fixture.gba");
  const gen=path.join(cwd,"gen"),classes=path.join(cwd,"classes"),probe=path.join(cwd,"Probe.java");
  const {rows,done}=build(cart,mutant,start),run=(bin,args)=>execFileSync(bin,args,{cwd,encoding:"utf8",timeout:120000});
  const stock=parse(run("python3",["-c",native,path.join(repo,"tools/tests/dma-writeonly-openbus-oracle.py"),oracle,cart,rows.length,MARK,END_MARK,BEGIN_MARK,SPAN_MARK]));
  run(process.execPath,[path.join(repo,"tools/recompiler.js"),cart,"2800","--java-dir",gen,"--no-cartridge","--audit",
    path.join(cwd,"audit.json"),"--profile",path.join(repo,"tools/profile-empty.json")]);
  fs.unlinkSync(cart);
  fs.writeFileSync(probe,`
package com.gba2apk.game;
final class Probe {
  public static void main(String[] argv){
    if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge required");
    Game g=new Game(new byte[0]);
    g.stepFrame(600000);
    if(g.rw(${SINK-8})!=(int)${BEGIN_MARK}L||g.rw(${SINK-4})!=(int)${SPAN_MARK}L||g.R[15]!=${done}||(g.CPSR&32)!=0||g.rw(${SINK+16*rows.length})!=${MARK}||g.rw(${SINK+16*rows.length+4})!=${END_MARK})
      throw new AssertionError("terminal ARM loop not reached");
    for(int i=0;i<${rows.length};i++){
      int p=${SINK}+16*i;
      System.out.printf("%08x %08x %08x %08x%n",g.rw(p),g.rw(p+4),g.rw(p+8),g.rw(p+12));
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
  const base=trial(false),relocated=trial(false,0xa04),other=trial(true);
  assert.deepEqual(relocated.stock,base.stock,"relocation changes the guest program addresses, not observations");
  assert.equal(other.rows.filter(r=>r.mutate).length,1);
  for(let i=0;i<other.rows.length;i++){
    if(other.rows[i].mutate){
      assert.deepEqual(other.stock[i].slice(0,2),base.stock[i].slice(0,2),"same literal must preserve registers");
      assert.equal((other.stock[i][2]^base.stock[i][2])>>>0,0x20000000,"only carry may differ");
      assert.equal(other.stock[i][3]^base.stock[i][3],1,"only the carry consumer may differ");
    }else assert.deepEqual(other.stock[i],base.stock[i],"mutation leaked at "+i);
  }
  console.log(`PASS ${base.rows.length*2} cold ARM logical-register cases, ${base.rows.length*8} words per engine across two layouts; stock mGBA = detached Java = exact status oracle; shift boundary mutation affects carry only`);
}finally{fs.rmSync(dir,{recursive:true,force:true});}

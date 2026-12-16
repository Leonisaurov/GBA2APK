"use strict";
// Two synthetic linked GNU CRT layouts, with actual main reading .data.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process");
const {describe,collect,guard}=require("../thumb-gnu-startup-copy");
assert.equal(process.argv.length,3,"usage: node detached-gnu-zero-data-fill.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]),repo=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-gnu-zero-"));
const ROM=0x08000000,MARK=0x6cef3182,SINK=0x02009000,DIRTY=0x7324ab75,UNKNOWN=0x83df1301;
function scenario(shift,dst,bytes,mode){
  const multi=mode==="references2"?2:mode==="references3"?3:mode==="references4"?4:0;
  const index=mode==="index-inner"||mode==="index-upper",palette=mode==="palette";
  const paletteAddr=palette?(shift?0x05000400-bytes:0x05000112):0;
  const colors=palette?Array.from({length:bytes/2},(_,i)=>
    [0x7fff,0,0x1f,0x7c00,0x03e0,0x21b7,0x6453,0x56a9][(i+(shift?2:0))%8]):[];
  const paletteWords=colors.filter((_,i)=>i%2===0).map((c,i)=>c+(colors[i*2+1]<<16));
  const bound=shift?5:2;
  const pointer=mode.startsWith("pointer"),wrong=!multi&&!index&&!palette&&!["zero","pointer"].includes(mode);
  const cell=index?bytes-4:shift?8:0,target=pointer?dst+bytes-4:index?(mode==="index-upper"?bound:1):0;
  const observed=pointer?[target,mode==="pointer-wrong-consumer"&&cell===0?target:0]:
    [0,wrong?UNKNOWN:0];
  // Nonascending slots and, in one layout, shared targets within the same record.
  const entries=(multi>=3?[[4,bytes-4],[0,bytes-8],[8,bytes-4],[12,bytes-8]]:[
    [shift?8:0,bytes-4],[shift?0:4,shift?bytes-4:bytes-8]
  ]).slice(0,multi);
  return {index,bound,palette,paletteAddr,colors,paletteWords,pointer,wrong,cell,target,multi,entries,
    observed:palette?[colors[0],colors.at(-1)]:index?[target,0]:multi?entries.slice(0,2).map(([,t])=>dst+t):observed};
}
function cart(shift,dst,bytes,mode){
  const {index,bound,palette,paletteAddr,colors,pointer,wrong,cell,target,multi,entries}=scenario(shift,dst,bytes,mode);
  // Above 256 KiB so the stock reference uses cartridge boot, not multiboot.
  const b=Buffer.alloc(0x40100),w=(p,v)=>b.writeUInt32LE(v>>>0,p+shift);
  const h=(p,v)=>b.writeUInt16LE(v,p+shift);
  b.writeUInt32LE((0xea000000|((0xc0+shift-8)/4))>>>0,0);b[0xb2]=0x96;
  [
    0xea000006,0,0,0,0,0,0,0,
    0xe3a00301,0xe5800208,0xe3a00012,0xe129f000,0xe59fd0b8,
    0xe3a0001f,0xe129f000,0xe59fd0b0,0xe28f0001,0xe12fff10,
  ].forEach((v,i)=>w(0xc0+4*i,v));
  [
    0x482b,0x0140,0xd20b,0x4678,0x0140,0xd30d,0x2202,0x0612,0x4b28,0x1a9b,0x1c16,0x0091,
    0xf000,0xf83d,0x4730,0x2140,0x0309,0x01c8,0xf000,0xf82c,0x4823,0x4924,0x1a09,0xf000,
    0xf827,0x4823,0x4923,0x1a09,0xf000,0xf822,0x4922,0x4a23,0x4c23,0xf000,0xf827,
    0x4923,0x4a23,0x4c24,0xf000,0xf822,0x4a23,0x4924,0x1a53,0xd002,0x4a23,0xf000,
    0xf81c,0x4923,0x4a23,0x4c24,0xf000,0xf816
  ].forEach((v,i)=>h(0x108+2*i,v));
  [0x4923,0x4824,0x6008,0x4b24,0xf000,0xf80f,0x2000,0x2100,0x4b22,0xf000,0xf80a,0xdf00]
    .forEach((v,i)=>h(0x170+2*i,v));
  [0x2203,0x1889,0x4391,0xd003,0x2200,0xc004,0x3904,0xd1fc,0x4770,0x4718,0x1aa3,
    0x2003,0x181b,0x4383,0xd003,0xc901,0xc201,0x3b04,0xd1fb,0x4770]
    .forEach((v,i)=>h(0x188+2*i,v));
  [0x03007fa0,0x03007f00,ROM,0x02000000,0x03000000,0x030000c0,0x02000000,0x02000000]
    .forEach((v,i)=>w(0x1b0+4*i,v));
  [0x03000624,0x02040000,ROM+0x301+shift,ROM+0x341+shift]
    .forEach((v,i)=>w(0x200+4*i,v));
  const src=ROM+0x500+shift+(shift?0x100:0);
  // Clear the unused linker tables: .data is the only transferred row.
  [src,dst,dst+bytes,src+bytes,0x03000000,0x03000000,
    src+bytes,src+bytes,0x03000000,src+bytes,0x02000000,0x02000000]
    .forEach((v,i)=>w(0x1d0+4*i,v));
  b.fill(0,src-ROM,src-ROM+bytes);
  if(pointer||index)b.writeUInt32LE(target,src-ROM+cell);
  colors.forEach((c,i)=>b.writeUInt16LE(c,src-ROM+i*2));
  for(const [slot,t] of entries)b.writeUInt32LE(dst+t,src-ROM+slot);
  if(mode==="opaque")b.writeUInt32LE(UNKNOWN,src-ROM+bytes-4);
  if(mode==="pointer-with-opaque")b.writeUInt32LE(UNKNOWN,src-ROM+4);
  h(0x300,0x4770); // empty constructors, separately guarded link
  // THUMB main: read first/last word and copy both to an EWRAM receipt.
  if(palette){
    const base=shift?6:0,dest=shift?5:1,ops=[];
    const load=(reg,literal)=>0x4800|(reg<<8)|((literal-((0x340+ops.length*2+4)&~3))/4);
    ops.push(load(base,0x3a0));
    ops.push(load(dest,0x3a4));
    colors.forEach((_,i)=>{
      const tmp=2+i%2;
      ops.push(0x8800|(i<<6)|(base<<3)|tmp,0x8000|(i<<6)|(dest<<3)|tmp);
    });
    ops.push(0x8802|(dest<<3),0x8803|((colors.length-1)<<6)|(dest<<3));
    ops.push(load(1,0x3a8),0x600a,0x604b);
    ops.push(load(0,0x3ac),0x6088,0xe7fe);
    ops.forEach((v,i)=>h(0x340+2*i,v));
    w(0x3a0,dst);w(0x3a4,paletteAddr);w(0x3a8,SINK);w(0x3ac,MARK);
  }else if(index){
    const base=shift?3:0,offset=shift?7:4;
    [0x480e|(base<<8),0x6802|(base<<3)|((cell/4)<<6),0x2a00|bound,0xd802,
      0x0090|offset,0x5805|(base<<3)|(offset<<6),0xe000,0x25ff,
      0x490b,0x600a,0x604d,0x480b,0x6088,0xe7fe].forEach((v,i)=>h(0x340+2*i,v));
    w(0x37c,dst);w(0x380,SINK);w(0x384,MARK);
  }else if(multi){
    const ops=[0x480e]; // pool at $37c (PC+$38)
    entries.forEach(([slot],i)=>{
      const ref=2+2*Math.min(2,i),other=ref+1;
      ops.push(0x6800|((slot/4)<<6)|ref,0x6800|(ref<<3)|other);
    });
    // Recalculate the two literal displacements for this code width.
    ops.push(0x4900|((0x380-((0x340+ops.length*2+4)&~3))/4),0x600a,0x604c);
    ops.push(0x4800|((0x384-((0x340+ops.length*2+4)&~3))/4),0x6088,0xe7fe);
    ops.forEach((v,i)=>h(0x340+2*i,v));
    w(0x37c,dst);w(0x380,SINK);w(0x384,MARK);
  }else{
    [0x4805,pointer?(0x6802|((cell/4)<<6)):0x6802,pointer?(mode==="pointer-wrong-consumer"?0x6803:0x6813):0x4805,
      pointer?0x46c0:0x6803,0x4905,0x600a,0x604b,0x4805,0x6088,0xe7fe]
      .forEach((v,i)=>h(0x340+2*i,v));
    w(0x358,dst);w(0x35c,dst+bytes-4);w(0x360,SINK);w(0x364,MARK);
  }
  const rows=describe(b);
  assert.equal(rows.length,3);
  assert.equal(rows[0].layout,"devkitarm-heap-and-constructors");
  assert.deepEqual([rows[0].src,rows[0].dst,rows[0].bytes],[src,dst,bytes]);
  const plans=collect(b);
  if(wrong){assert.deepEqual(plans,[]);return b;}
  assert.equal(plans.length,1);
  assert.equal(plans[0].kind,palette?"startupPaletteRecord":index?"zeroTableInitialIndex":multi?"zeroRecordRamReferences":pointer?"zeroRecordRamReference":"zeroDataFill");
  if(pointer){
    assert.deepEqual([plans[0].cellWord,plans[0].targetDelta],[cell/4,bytes-4]);
    for(const invalid of [dst+bytes,dst+cell,target+1]){
      const changed=Buffer.from(b);
      changed.writeUInt32LE(invalid,src-ROM+cell);
      assert.deepEqual(collect(changed),[]);
    }
    const overlap=Buffer.from(b);
    overlap.writeUInt32LE(src,0x1dc+shift); // re-use .data source in a live .iwram row
    overlap.writeUInt32LE(0x03000004,0x1e4+shift);
    assert.deepEqual(describe(overlap),[]);
    assert.deepEqual(collect(overlap),[]);
    const overlappingLiteral=Buffer.from(b);
    overlappingLiteral.writeUInt16LE(0x4800,0x340+shift); // inside the consuming instructions
    assert.deepEqual(collect(overlappingLiteral),[]);
  }
  if(multi){
    assert.deepEqual(plans[0].entries,entries.map(([slot,targetDelta])=>({cellWord:slot/4,targetDelta})));
    const mutate=(f)=>{const changed=Buffer.from(b);f(changed);assert.deepEqual(collect(changed),[]);};
    const [first,second]=entries;
    mutate(x=>x.writeUInt32LE(dst+second[0],src-ROM+first[0])); // pointee is another nonzero reference
    mutate(x=>x.writeUInt32LE(dst+bytes,src-ROM+second[0])); // outside this row
    mutate(x=>x.writeUInt32LE(dst+second[1]+1,src-ROM+second[0])); // unaligned target
    mutate(x=>x.writeUInt32LE(UNKNOWN,src-ROM+bytes-4)); // nonzero pointee
    mutate(x=>x.writeUInt16LE(0x6824,0x348+shift)); // clobber the second ref during the dereference
    mutate(x=>x.writeUInt16LE(0x6804|((first[0]/4)<<6),0x346+shift)); // repeats first slot; leaves second unproved
    mutate(x=>x.writeUInt16LE(0x4801,0x340+shift)); // base pool aliases code
    if(multi===4)mutate(x=>{ // a fifth actual reference is outside the witness budget
      x.writeUInt32LE(dst+bytes-4,src-ROM+16);
      x.writeUInt16LE(0x6902,0x352+shift);
      x.writeUInt16LE(0x6813,0x354+shift);
    });
  }
  if(index){
    assert.deepEqual([plans[0].cellWord,plans[0].value],[cell/4,target]);
    const base=shift?3:0,offset=shift?7:4;
    const mutate=(f)=>{const changed=Buffer.from(b);f(changed);assert.deepEqual(collect(changed),[]);};
    mutate(x=>x.writeUInt32LE(bound+1,src-ROM+cell));
    mutate(x=>x.writeUInt32LE(UNKNOWN,src-ROM+4)); // unowned table payload
    mutate(x=>x.writeUInt16LE(0x2a00|(cell/4),0x344+shift)); // index overlaps table
    mutate(x=>x.writeUInt16LE(0xda02,0x346+shift)); // signed BGE is not BHI
    mutate(x=>x.writeUInt16LE(0xd8ff,0x346+shift)); // backward or overlapping guard
    mutate(x=>x.writeUInt16LE(0xd83f,0x346+shift)); // target after known code window
    mutate(x=>x.writeUInt16LE(0x0050|offset,0x348+shift)); // halfword scale
    mutate(x=>x.writeUInt16LE(0x5805|(((base+1)&7)<<3)|(offset<<6),0x34a+shift)); // wrong table base
    mutate(x=>x.writeUInt32LE(dst+1,0x37c+shift));
  }
  if(palette){
    assert.deepEqual(plans[0].colors,colors.map(c=>[c&31,(c>>>5)&31,(c>>>10)&31]));
    const base=shift?6:0,dest=shift?5:1;
    const mutate=(f)=>{const changed=Buffer.from(b);f(changed);assert.deepEqual(collect(changed),[]);};
    mutate(x=>x.writeUInt32LE(dst+2,0x3a0+shift)); // first bytes not owned
    mutate(x=>x.writeUInt32LE(paletteAddr+1,0x3a4+shift)); // unaligned PRAM
    mutate(x=>x.writeUInt32LE(0x05000200-bytes+2,0x3a4+shift)); // crosses BG boundary
    mutate(x=>x.writeUInt32LE(0x05000400-bytes+2,0x3a4+shift)); // crosses OBJ boundary
    mutate(x=>x.writeUInt32LE(0x06000000,0x3a4+shift)); // not palette RAM
    mutate(x=>x.writeUInt16LE(0x8000,src-ROM)); // not RGB555
    mutate(x=>x.writeUInt16LE(0x8800|(base<<3)|dest,0x344+shift)); // clobbers destination base
    mutate(x=>x.writeUInt16LE(0x8042|(dest<<3),0x346+shift)); // swapped write lane
    mutate(x=>x.writeUInt16LE(0x7002|(dest<<3),0x346+shift)); // byte instead of halfword
    mutate(x=>x.writeUInt16LE(0x8803|(base<<3),0x348+shift)); // repeated read, leaves a color unowned
  }
  assert(!Object.hasOwn(plans[0],"words"));
  const cond=guard(plans).slice(3).split("){")[0];
  const matches=new Function("R", "return "+cond);
  const r=[];
  r[1]=src;r[2]=dst;r[3]=bytes;r[4]=dst+bytes;r[14]=rows[0].link;
  assert(matches(r));
  for(const reg of [1,2,3,4,14]){
    const alter=r.slice();alter[reg]+=4;
    assert(!matches(alter));
  }
  // An all-zero executable-WRAM *source* isn't a .data fill authority.
  const codeTwin=Buffer.from(b);
  codeTwin.writeUInt32LE(dst,0x1d8+shift); // .data length zero
  codeTwin.writeUInt32LE(src,0x1dc+shift);
  codeTwin.writeUInt32LE(0x03000000+bytes,0x1e4+shift);
  const codeRows=describe(codeTwin);
  assert.equal(codeRows[1].bytes,bytes);
  assert.deepEqual(collect(codeTwin),[]);
  return b;
}
const native=String.raw`
import ctypes,runpy,struct,sys
from pathlib import Path
stock=ctypes.CDLL(sys.argv[2])
assert ctypes.c_char_p.in_dll(stock,"gitCommit").value==b"26b7884bc25a5933960f3cdcd98bac1ae14d42e2"
snapshot=runpy.run_path(sys.argv[1])["snapshot"]
state=snapshot(Path(sys.argv[2]),Path(sys.argv[3]).read_bytes(), frames=20)
marker=struct.pack("<I",int(sys.argv[4]))
pos=state.find(marker,0x1000)
assert pos>=8 and state.find(marker,pos+1)==-1
print(*struct.unpack_from("<2I",state,pos-8))
# Pinned GBASerializedState ends with IWRAM then EWRAM; compare the whole row,
# including references not in the two-word completion receipt.
assert len(state)>=0x61000 and struct.unpack_from("<I",state)[0]==0x01000007
assert pos==0x21000+0x9000+8
dst,n=int(sys.argv[5])-0x03000000,int(sys.argv[6])
assert 0<=dst<=0x8000-n and not(dst&3 or n&3)
print(*struct.unpack_from("<"+str(n//4)+"I",state,0x19000+dst))
pal=int(sys.argv[7])
if pal:
    at=0x800+pal-0x05000000
    assert 0x800<at and at+n<=0xc00
    assert struct.unpack_from("<H",state,at-2)[0]==0
    if at+n<0xc00:
        assert struct.unpack_from("<H",state,at+n)[0]==0
    print(*struct.unpack_from("<"+str(n//2)+"H",state,at))
`;
const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const j=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
function trial(shift,dst,bytes,mode){
  const {index,palette,paletteAddr,colors,paletteWords,pointer,wrong,cell,target,multi,entries,observed}=scenario(shift,dst,bytes,mode);
  const cwd=fs.mkdtempSync(path.join(dir,"trial-")),file=path.join(cwd,"fixture.gba");
  const gen=path.join(cwd,"gen"),classes=path.join(cwd,"classes"),probe=path.join(cwd,"Probe.java");
  const run=(bin,args)=>execFileSync(bin,args,{cwd,encoding:"utf8",timeout:120000});
  fs.writeFileSync(file,cart(shift,dst,bytes,mode));
  const [stock,stockRow,stockPalette]=run("python3",["-c",native,path.join(repo,"tools/tests/dma-writeonly-openbus-oracle.py"),
    oracle,file,MARK,dst,bytes,paletteAddr]).trim().split("\n");
  assert.equal(stock,observed.join(" "));
  if(palette)assert.equal(stockPalette,colors.join(" "));
  if(!wrong){
    const expected=palette?paletteWords:Array(bytes/4).fill(0);
    if(pointer||index)expected[cell/4]=target;
    for(const [slot,t] of entries)expected[slot/4]=dst+t;
    assert.equal(stockRow,expected.join(" "));
  }
  run(process.execPath,[path.join(repo,"tools/recompiler.js"),file,"512","--java-dir",gen,
    "--typed-crt","--no-cartridge","--audit",path.join(cwd,"audit.json"),"--profile",path.join(repo,"tools/profile-empty.json")]);
  fs.unlinkSync(file);
  const audit=JSON.parse(fs.readFileSync(path.join(cwd,"audit.json"),"utf8"));
  const data=audit.gnuStartupWordCopies.rows[0];
  assert.equal(data.representedBytes,wrong?0:bytes);
  if(!wrong){
    const java=fs.readFileSync(path.join(gen,"NativeGnuCrtWords.java"),"utf8");
    assert(!java.includes("case ")&&java.includes(palette?"<<16":index?`?${target}:0;`:pointer?"?"+dst+"+"+(bytes-4)+":0;":"return 0;"));
    for(const [slot,targetDelta] of entries)assert(java.includes(`if(index==${slot/4})return ${dst}+${targetDelta};`));
  }
  fs.writeFileSync(probe,`
package com.gba2apk.game;
final class Probe {
  public static void main(String[] argv){
    if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge required");
    Game g=new Game(new byte[0]);
    for(int p=${dst-4};p<=${dst+bytes};p+=4)g.ww(p,${DIRTY});
    try{g.stepFrame(600000);}
    catch(IllegalStateException e){
      if(!${wrong}||!e.getMessage().contains("cartucho"))throw e;
      for(int p=${dst-4};p<=${dst+bytes};p+=4)
        if(g.rw(p)!=${DIRTY})throw new AssertionError("unknown row wrote data");
      System.out.println("untyped");return;
    }
    if(${wrong}||g.rw(${SINK+8})!=${MARK})throw new AssertionError("missing completion");
    for(int p=${dst};p<${dst+bytes};p+=4)
      if(g.rw(p)!=(${palette?paletteWords.map((v,i)=>`p==${dst+i*4}?${v}:`).join("")+"0":
          entries.map(([s,t])=>`p==${dst+s}?${dst+t}:`).join("")+`p==${dst+cell}?${target}:0`}))
        throw new AssertionError("incorrect data word");
    ${palette?`int[] color={${colors.join(",")}};
    for(int i=0;i<color.length;i++)if(g.rh(${paletteAddr}+i*2)!=color[i])throw new AssertionError("incorrect palette");
    if(g.rh(${paletteAddr-2})!=0||g.rh(${paletteAddr+bytes})!=0)throw new AssertionError("palette neighbor changed");`:""}
    if(g.rw(${dst-4})!=${DIRTY}||g.rw(${dst+bytes})!=${DIRTY})
      throw new AssertionError("neighbor changed");
    System.out.println(g.rw(${SINK})+" "+g.rw(${SINK+4}));
  }
}
`);
  run(j,["-Xmx380m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
    "-source","8","-target","8","-d",classes,...sources(gen),...sources(path.join(repo,"java/src/com/gba2apk/game")),probe]);
  const result=run(j,["-Xmx96m","-cp",classes,"com.gba2apk.game.Probe"]).trim();
  assert.equal(result,wrong?"untyped":stock);
}
try{
  for(const [shift,dst,bytes] of [[0,0x03004030,16],[0x60,0x030062a0,36]])
    for(const mode of ["zero","opaque","pointer","pointer-with-opaque","pointer-wrong-consumer"])trial(shift,dst,bytes,mode);
  for(const [shift,dst,bytes] of [[0,0x03004030,28],[0x60,0x030062a0,36]])
    for(const mode of ["references2","references3","references4"])trial(shift,dst,bytes,mode);
  for(const [shift,dst,bytes] of [[0,0x03004030,28],[0x60,0x030062a0,36]])
    for(const mode of ["index-inner","index-upper"])trial(shift,dst,bytes,mode);
  for(const [shift,dst,bytes] of [[0,0x03004030,8],[0x60,0x030062a0,12]])trial(shift,dst,bytes,"palette");
  console.log("PASS typed BG and OBJ palettes in two relocated GNU .data layouts");
  console.log("PASS bounded initial table indices in two relocated GNU .data layouts");
  console.log("PASS two relocated GNU .data zero fills and up to four proved RAM references; stock and detached results, opaque/overlap/consumer rejection, neighbor guards");
}finally{fs.rmSync(dir,{recursive:true,force:true});}

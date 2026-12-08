"use strict";
// Test-only preload injects the adapter at the exact stock backend boundary.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process"),
    {createHash}=require("node:crypto");
const B=0x08000000,root=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"crt-closed-adapter-"));
const hash=rom=>createHash("sha256").update(rom).digest("hex");
function fixture(layout,oversize=false){
    const r=Buffer.alloc(0x700,0xff);
    const p=layout?0x304:0x202, pred=layout?0x3f0:0x15a, ven=layout?0x128:0xc0,
        pool=(p+24)&~3, data=layout?0x5a0:0x404;
    const [src,dst,count]=layout?[1,7,3]:[5,4,6], mask=oversize?0x01:layout?0x35:0x81,
        stride=oversize?4:layout?16:8, n=stride*(oversize?33:3), dest=layout?0x03001200:0x02002414;
    const w=(at,v)=>r.writeUInt32LE(v>>>0,at),h=(at,v)=>r.writeUInt16LE(v,at);
    const br=(at,target)=>0xe000|(((target-at-4)/2)&2047);
    const l=(at,target,reg)=>0x4800|(reg<<8)|((target-((at+4)&~3))/4);
    r[0xb2]=0x96;
    w(0,0xea000000|((ven-8)/4));w(ven,0xe59f7000);w(ven+4,0xe12fff17);w(ven+8,B+pred+1);
    h(pred,br(pred,p));
    const first=layout?[l(p,pool+4,dst),0x2000|(count<<8)|n,l(p+4,pool,src)]:
        [l(p,pool,src),l(p+2,pool+4,dst),0x2000|(count<<8)|n];
    [...first,0xc800|(src<<8)|mask,0xc000|(dst<<8)|mask,0x3800|(count<<8)|stride,
        0xd1fb,br(p+14,p+16),0xe7fe].forEach((v,i)=>h(p+2*i,v));
    w(pool,B+data);w(pool+4,dest);
    // Author-side symbol extent/data words, independent of emitted reader.
    const cells=Array.from({length:n/4},(_,i)=>({address:B+data+4*i,width:4,
        value:(0xff001233+0x100223*i+layout*0x1130000)>>>0}));
    for(const c of cells)w(c.address-B,c.value);
    const claim={id:"startup-array",owner:"fixture-initialized-array",type:"immutable-copy-source",
        start:B+data,bytes:n,cells};
    return {r,p,pred,src,dst,count,data,n,dest,claim};
}
const preload=path.join(dir,"preload.js"), adapter=path.join(root,"tools","closed-thumb-crt-copy.js"),
    backend=path.join(root,"tools","java_backend.js");
fs.writeFileSync(preload,`
const assert=require("node:assert/strict");
const backend=${JSON.stringify(backend)}, stock=require(backend),
    {install}=require(${JSON.stringify(adapter)});
require.cache[backend].exports=function(dest,rom,entry,blocks,...args){
  const witness=JSON.parse(process.env.GBA_TEST_CRT_WITNESS);
  if(witness.mutation==="duplicate"){
    const source=blocks.find(b=>b.lines.some(l=>l.includes("LDMIA")));
    blocks.push({...source,lines:source.lines.slice()});
  }
  if(witness.mutation==="second-effect"){
    const marker="  /* 0x"+witness.site.toString(16)+":";
    const slots=blocks.flatMap(b=>b.lines.map((line,i)=>({b,line,i})).filter(x=>x.line.startsWith(marker)));
    assert.equal(slots.length,2);
    const {b,i}=slots[1];
    b.lines[i+1]+=" /* stale rendered effect */";
  }
  const before=JSON.stringify(blocks);
  const result=install(rom,blocks,witness.evidence);
  assert.equal(result.status,witness.status,JSON.stringify(result));
  if(witness.reason)assert.equal(result.reason,witness.reason);
  if(result.status==="unchanged")assert.equal(JSON.stringify(blocks),before);
  else{
    assert.equal(result.admission,false);
    assert.equal(result.iterations,3);
    const prior=JSON.parse(before);
    const changed=blocks.flatMap((b,i)=>b.lines.filter((l,j)=>l!==prior[i].lines[j]));
    assert.equal(changed.length,2);
    assert.match(changed[0],/readProvedCartWord/);
  }
  return stock(dest,rom,entry,blocks,...args);
};`);
function run(exe,args,env){
    const p=spawnSync(exe,args,{cwd:root,env:{...process.env,...env},encoding:"utf8",maxBuffer:4*1024*1024});
    if(p.error)throw p.error;
    assert.equal(p.status,0,p.stdout+p.stderr);
}
function compile(f,name,claim,status,reason,mutation){
    const base=path.join(dir,name),gen=path.join(base,"gen"), input=path.join(base,"synthetic.gba");
    fs.mkdirSync(base); fs.writeFileSync(input,f.r);
    run(process.execPath,["--require",preload,"tools/recompiler.js",input,"64","--profile",
        "tools/profile-empty.json","--no-cartridge","--java-dir",gen],{
        GBA_TEST_CRT_WITNESS:JSON.stringify({status,reason,mutation,site:B+f.p+6,evidence:{version:1,sha256:mutation==="stale"?"0".repeat(64):hash(f.r),claim}})});
    fs.unlinkSync(input);
    return {base,gen};
}
function jvm(f,{base,gen}){
    const jp=path.join(base,"ClosedCopyProbe.java"), classes=path.join(base,"classes"),
        src=path.join(root,"java/src/com/gba2apk/game");
    const js=d=>fs.readdirSync(d).filter(a=>a.endsWith(".java")).map(a=>path.join(d,a));
    fs.mkdirSync(classes);
    const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
    fs.writeFileSync(jp,`
package com.gba2apk.game;
public final class ClosedCopyProbe{
  static void check(boolean ok){if(!ok)throw new AssertionError();}
  public static void main(String[] a){
    check(Program.NO_CARTRIDGE);
    Game g=new Game(new byte[0]);
    for(int i=-1;i<=${f.n};i++)g.wb(${f.dest}+i,0x6a);
    g.stepLogicFrame(700000);
    int[] words={${f.claim.cells.map(c=>"0x"+c.value.toString(16)).join(",")}};
    for(int i=0;i<words.length;i++)check(g.rw(${f.dest}+i*4)==words[i]);
    check(g.rb(${f.dest}-1)==0x6a&&g.rb(${f.dest+f.n})==0x6a);
    check(g.R[${f.src}]==${B+f.data+f.n}&&g.R[${f.dst}]==${f.dest+f.n}&&g.R[${f.count}]==0);
  }
}`);
    run(java,["-Xmx260m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...js(gen),...js(src),jp]);
    run(java,["-Xmx128m","-cp",classes,"com.gba2apk.game.ClosedCopyProbe"]);
}
try{
    for(const layout of [0,1]){
        const f=fixture(layout);
        jvm(f,compile(f,"pass-"+layout,f.claim,"lowered-one-closed-copy"));
        compile(f,"partial-cells-"+layout,{...f.claim,cells:f.claim.cells.slice(1)},"unchanged","immutable-lanes");
        compile(f,"unknown-code-data-"+layout,{...f.claim,start:B+f.p},"unchanged",
            f.p%4?"source-ownership":"source-overlap");
    }
    const alternate=fixture(0);
    alternate.r.writeUInt16LE(0xd000,alternate.pred);
    compile(alternate,"conditional-ingress",alternate.claim,"unchanged","closed-entry");
    const oversize=fixture(0,true),good=fixture(1);
    compile(oversize,"compact-missing-last-word",{...oversize.claim,cells:oversize.claim.cells.slice(0,-1)},
        "unchanged","immutable-lanes");
    compile(oversize,"compact-second-rendering-stale",oversize.claim,"unchanged","emitted-effect","second-effect");
    compile(good,"foreign-evidence",good.claim,"unchanged","input","stale");
    compile(good,"duplicate-emitted-site",good.claim,"unchanged","emitted-site","duplicate");
    console.log("Closed Thumb CRT adapter: 2 stock CLI-backed detached JVM copies, 9 unchanged refusals");
}finally{fs.rmSync(dir,{recursive:true,force:true});}

"use strict";
// Independent boundary fixture. Only the authority is injected: the actual
// compiler, pointer sweep, decoder, audit and Java backend are untouched.
const assert=require("node:assert/strict"), fs=require("node:fs"), os=require("node:os"),
    path=require("node:path"), {spawnSync}=require("node:child_process"), {createHash}=require("node:crypto");
const root=path.resolve(__dirname,"../.."), B=0x08000000;
const temps=fs.mkdtempSync(path.join(os.tmpdir(),"data-fence-boundaries-"));
const backend=path.join(root,"tools/java_backend.js");
const preload=path.join(temps,"preload.js");
fs.writeFileSync(preload,`
const fs=require("node:fs"), Module=require("node:module");
const load=Module._load, backend=${JSON.stringify(backend)};
const emit=require(backend);
require.cache[backend].exports=function(out,rom,entry,blocks,...args){
  fs.writeFileSync(process.env.EMITTED,JSON.stringify(blocks.map(b=>[b.key,b.lines])));
  return emit(out,rom,entry,blocks,...args);
};
Object.assign(require.cache[backend].exports,emit);
Module._load=function(request,parent,main){
  if(process.env.MOCK_FENCE&&(request.endsWith("/closed-startup-data-fence")||request.endsWith("/closed-startup-data-fence.js")))
    return {inspect(rom,evidence){
      return Object.freeze({intersects(a,n){
        return evidence.ranges.some(r=>a<r.start+r.bytes&&r.start<a+n);
      }});
    }};
  return load.apply(this,arguments);
};`);
function layout(offset, genuine=false){
    const rom=Buffer.alloc(0x900,0xff), boot=0xc0+offset, arm=0x230+offset,
        thumb=0x332+offset, callee=0x3d8+offset, pool=0x504+offset;
    const W=(a,v)=>rom.writeUInt32LE(v>>>0,a), H=(a,v)=>rom.writeUInt16LE(v,a);
    const branch=(a,b)=>0xea000000|(((b-a-8)>>2)&0xffffff);
    const call=(a,b)=>{
        const d=b-a-4;H(a,0xf000|((d>>12)&2047));H(a+2,0xf800|((d>>1)&2047));
    };
    rom[0xb2]=0x96;W(0,branch(0,boot));W(boot,branch(boot,genuine?arm:boot));
    W(arm,0xe3a00001);W(arm+4,0xe3a01002);W(arm+8,branch(arm+8,arm+8));
    H(thumb-2,0x2001);call(thumb,callee);H(thumb+4,0xe7fe);H(callee,0x4770);
    // Repeated literal values must not weaken a destination-based fence.
    [arm,arm+4,arm+4,thumb-1,thumb+1].forEach((x,i)=>W(pool+4*i,B+x));
    const evidence={romSha256:createHash("sha256").update(rom).digest("hex"),
        ranges:[arm+4,thumb+2].map((x,i)=>({start:B+x,bytes:4,id:"fixture"+i,
            hexBytes:rom.subarray(x,x+4).toString("hex"),kind:"initialized-data"}))};
    return {rom,evidence,arm:B+arm,thumb:B+thumb,callee:B+callee,genuine};
}
function run(tag,f,policy){
    const rom=path.join(temps,tag+".gba"), output=path.join(temps,tag),
        emitted=path.join(temps,tag+".blocks"), audit=path.join(temps,tag+".audit"),
        evidence=path.join(temps,tag+".json");
    fs.writeFileSync(rom,f.rom);fs.writeFileSync(evidence,JSON.stringify(f.evidence));
    const args=["--require",preload,"tools/recompiler.js",rom,"128",
        "--profile","tools/profile-empty.json","--no-cartridge","--java-dir",output,"--audit",audit];
    if(policy)args.push("--closed-startup-data-fence",evidence);
    const r=spawnSync(process.execPath,args,{cwd:root,encoding:"utf8",
        env:{...process.env,EMITTED:emitted,MOCK_FENCE:policy==="mock"?"1":""}});
    assert.equal(r.status,0,r.stdout+r.stderr);
    return {rows:new Map(JSON.parse(fs.readFileSync(emitted))),
        audit:JSON.parse(fs.readFileSync(audit)),
        java:fs.readdirSync(output).sort().map(p=>[p,fs.readFileSync(path.join(output,p),"base64")])};
}
const instructions=(rows,key)=>rows.get(key)?.filter(l=>/^\s*\/\* 0x/.test(l)).map(l=>Number(l.match(/0x[0-9a-f]+/)[0]))||[];
try {
    for(const delta of [0,0x60]){
        const f=layout(delta), baseline=run("stock"+delta,f), rootEdge=layout(delta,true),
            real=run("edge"+delta,rootEdge);
        assert.ok(baseline.rows.has(f.arm+4));
        assert.ok(instructions(baseline.rows,f.arm).includes(f.arm+4));
        assert.ok(baseline.rows.has(f.thumb+1));
        assert.ok(instructions(baseline.rows,f.thumb-1).includes(f.thumb));
        assert.ok(baseline.rows.has(f.callee+1));
        assert.ok(instructions(real.rows,f.arm).includes(f.arm+4));
        if(process.argv.includes("--baseline"))continue;
        const active=run("fence"+delta,f,"mock");
        assert.equal(active.audit.closedStartupDataFence.status,"certified");
        assert.ok(active.audit.closedStartupDataFence.blocked>0);
        assert.ok(!active.rows.has(f.arm+4),"direct speculative ARM pointer into claimed data");
        assert.ok(!instructions(active.rows,f.arm).includes(f.arm+4),"ARM walk from outside claimed data");
        assert.ok(!active.rows.has(f.thumb+1),"Thumb BL prefix starts outside but its suffix overlaps");
        assert.ok(!instructions(active.rows,f.thumb-1).includes(f.thumb),"Thumb walk must check the full BL span too");
        assert.ok(!active.rows.has(f.callee+1),"vetoed BL must not enqueue its speculative target");
        const genuine=run("real"+delta,rootEdge,"mock");
        assert.ok(instructions(genuine.rows,f.arm).includes(f.arm+4),"a genuine edge must keep its original decoding");
        const unproved=run("unproved"+delta,rootEdge,"actual");
        assert.equal(unproved.audit.closedStartupDataFence.status,"unproved");
        assert.deepEqual(unproved.java,real.java,"failure to prove must not change emitted Java");
    }
    console.log(process.argv.includes("--baseline")?"Stock fence boundary reproduction: two independent relocations":"Speculative data fence: two relocations, ARM seed/walk, Thumb BL suffix, genuine direct edge, unproved Java identity");
} finally{fs.rmSync(temps,{recursive:true,force:true});}

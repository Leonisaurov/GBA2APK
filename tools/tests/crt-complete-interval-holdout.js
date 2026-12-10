"use strict";
// Independent layouts for startup copy admission: the complete interval and
// ingress are separate requirements. No fixture uses a commercial ROM.
const assert=require("node:assert/strict");
const {inspect}=require("../thumb-counted-multiple-copy");
const {buildLedger}=require("../typed-immutable-rom-ledger");
const {lower}=require("../typed-cart-load-consumer");
const {translateThumb}=require("../arm");
const ROM=0x08000000;
const S=[
    {entry:0x122,data:0x208,pool:0x180,dst:0x020003c0,srcReg:5,dstReg:2,ctr:3,lanes:[0,4,6],iterations:9},
    {entry:0x1d8,data:0x3a0,pool:0x240,dst:0x03001514,srcReg:7,dstReg:0,ctr:4,lanes:[2,5],iterations:33},
];
function make(spec, defect="") {
    const {entry:e,data,pool,dst,srcReg,dstReg,ctr,lanes,iterations}=spec;
    const rom=Buffer.alloc(0x520,0xff), h=(a,v)=>rom.writeUInt16LE(v,a), w=(a,v)=>rom.writeUInt32LE(v>>>0,a);
    const pred=e-2, loop=e+6, stride=lanes.length*4, n=iterations*stride, source=ROM+data;
    const mask=lanes.reduce((r,i)=>r|1<<i,0);
    rom[0xb2]=0x96; w(0,0xea00002e); w(0xc0,0xe59f0000); w(0xc4,0xe12fff10); w(0xc8,ROM+pred+1);
    // The condition introduces a real extra edge from the rooted corridor
    // into LDMIA, before either base or the count was validated.
    h(pred,defect==="extra-ingress"?0xd102:0xe7ff);
    for(const [i,[reg,value]] of [[ctr,n],[dstReg,dst],[srcReg,source]].entries()){
        const p=e+2*i, at=pool+4*i;
        h(p,0x4800|(reg<<8)|((at-((p+4)&~3))/4));
        w(at,value);
    }
    h(loop,0xc800|(srcReg<<8)|mask); h(loop+2,0xc000|(dstReg<<8)|mask);
    h(loop+4,0x3800|(ctr<<8)|stride); h(loop+6,0xd1fb); h(loop+8,0xe7ff); h(loop+10,0xe7fe);
    for(let i=0;i<n;i+=4)w(data+i,((i+1)*0x1020457)^((e+3)*0x110345));
    const incoming=new Map();
    for(let p=e;p<=loop+8;p+=2)incoming.set(ROM+p,{complete:true,from:new Set([ROM+p-2])});
    incoming.get(ROM+loop).from.add(ROM+loop+6);
    if(defect==="extra-ingress")incoming.get(ROM+loop).from.add(ROM+pred);
    if(defect==="open-join")incoming.get(ROM+loop+2).complete=false;
    const claim=(id,owner,start,bytes)=>({id,owner,type:"immutable-copy-source",start,bytes,
        cells:Array.from({length:bytes/4},(_,i)=>{const address=start+4*i;
            return {address,width:4,value:rom.readUInt32LE(address-ROM)};})});
    const nClaim=defect==="prefix-only"?n-stride:n;
    const claims=[claim("init","author-data",source,nClaim)];
    if(defect==="second-owner")claims.push(claim("overlap","other-data",source+n-4,4));
    const protectedSpans=[{start:ROM+pred,bytes:20},{start:ROM+pool,bytes:12}];
    if(defect==="last-byte-protected")protectedSpans.push({start:source+n-1,bytes:1});
    const ledger=buildLedger(rom,{claims,protectedSpans});
    // The intended source role and bounds come from the independently
    // authored object layout, NOT by granting ownership to its pointer.
    const owns=({start,end,kind})=>start===ROM+spec.data&&end===ROM+spec.data+n&&
        kind==="initialized-data"&&Array.from({length:n/4},(_,i)=>i).every(i=>
            ledger.inspect("init",start+4*i,4).status==="consistent");
    return {rom,entry:ROM+e,predecessor:ROM+pred,loop:ROM+loop,n,stride,iterations,source,lanes,
        incoming,owns,claims,protectedSpans};
}
function lowerRows(f,count) {
    const {rom,loop,source,stride,claims}=f, key=loop|1;
    return lower(rom,{key,original:translateThumb(rom.readUInt16LE(loop-ROM),loop,null),claims,
        protectedSpans:f.protectedSpans,
        options:Array.from({length:count},(_,i)=>({id:"init",address:source+i*stride}))});
}
function test() {
    for(const spec of S){
        const f=make(spec), plan=inspect(f.rom,f);
        assert.ok(plan);
        assert.equal(plan.bytes,f.n); assert.equal(plan.iterations,spec.iterations);
        assert.deepEqual(plan.lanes,spec.lanes);
        for(const defect of ["prefix-only","second-owner","last-byte-protected","extra-ingress","open-join"]){
            const m=make(spec,defect);
            assert.equal(inspect(m.rom,m),null,defect);
            if(defect==="extra-ingress"||defect==="open-join")assert.ok(m.owns({
                start:m.source,end:m.source+m.n,kind:"initialized-data"}),"ownership is still complete");
            else assert.equal(m.incoming.get(m.loop).from.size,2,"ingress is still closed");
        }
        if(spec.iterations<=32){
            const complete=lowerRows(f,spec.iterations);
            assert.equal(complete.accepted,plan.iterations);
            const fragment=lowerRows(make(spec,"prefix-only"),spec.iterations);
            assert.equal(fragment.status,"guarded-typed-cart-load-multiple");
            assert.equal(fragment.accepted,plan.iterations-1);
            assert.equal(fragment.denied,1);
        }else{
            assert.equal(lowerRows(f,spec.iterations).status,"unchanged","legacy switch helper remains bounded");
            const fragment=lowerRows(f,32);
            assert.equal(fragment.status,"guarded-typed-cart-load-multiple");
            assert.equal(fragment.accepted,32);
            assert.ok(fragment.accepted<plan.iterations,"a truncated success alone must not authorize emission");
        }
    }
    console.log("CRT full-interval holdout: two layouts, ten structural/ownership refusals, two unsafe partial-lowering witnesses");
}

// Run once the optional adapter is available. Capture genuine emitted stock
// blocks via the Node require hook. Nothing here changes the CLI by default.
function testAdapter() {
    const fs=require("node:fs"), os=require("node:os"), path=require("node:path");
    const {spawnSync}=require("node:child_process"), {createHash}=require("node:crypto");
    const root=path.resolve(__dirname,"../.."), dir=fs.mkdtempSync(path.join(os.tmpdir(),"crt-complete-"));
    const backend=path.join(root,"tools/java_backend.js"), adapter=path.join(root,"tools/closed-thumb-crt-copy.js");
    try{
        const preload=path.join(dir,"preload.js");
        fs.writeFileSync(preload,`
const assert=require("node:assert/strict"), fs=require("node:fs");
const path=${JSON.stringify(backend)}, original=require(path);
const {install}=require(${JSON.stringify(adapter)});
require.cache[path].exports=function(output,rom,entry,blocks,...rest){
    const before=JSON.stringify(blocks), test=JSON.parse(process.env.CRT_INTERVAL_CASE);
    const r=install(rom,blocks,test.evidence);
    assert.equal(r.status,test.expect,JSON.stringify(r));
    assert.equal(r.admission,false);
    if(test.reason)assert.equal(r.reason,test.reason,JSON.stringify(r));
    if(test.expect==="unchanged")assert.equal(JSON.stringify(blocks),before);
    else{
        assert.equal(r.iterations,test.iterations);
        const old=JSON.parse(before), changes=blocks.flatMap((b,i)=>b.lines.filter((line,j)=>line!==old[i].lines[j]));
        assert.equal(changes.length,2);
        if(test.iterations<=32)
            assert.ok(changes.every(x=>(x.match(/case 0x/g)||[]).length===test.iterations));
        else assert.ok(changes.every(x=>x.includes("readProvedCartWord")&&!/case 0x/.test(x)));
    }
    fs.writeFileSync(test.receipt,JSON.stringify(r));
    return original(output,rom,entry,blocks,...rest);
};`);
        function run(name,f,expect,reason){
            const input=path.join(dir,name+".gba"), output=path.join(dir,name), receipt=path.join(dir,name+".json");
            fs.writeFileSync(input,f.rom);
            const evidence={version:1,sha256:createHash("sha256").update(f.rom).digest("hex"),claim:f.claims[0]};
            const result=spawnSync(process.execPath,["--require",preload,"tools/recompiler.js",input,
                "128","--profile","tools/profile-empty.json","--no-cartridge","--java-dir",output],
                {cwd:root,env:{...process.env,CRT_INTERVAL_CASE:JSON.stringify({
                    evidence,expect,reason,receipt,iterations:f.iterations
                })},encoding:"utf8",maxBuffer:4*1024*1024});
            if(result.error)throw result.error;
            assert.equal(result.status,0,result.stdout+result.stderr);
            assert.equal(JSON.parse(fs.readFileSync(receipt)).status,expect);
        }
        run("closed-nine",make(S[0]),"lowered-one-closed-copy");
        run("prefix-only",make(S[0],"prefix-only"),"unchanged","unclassified-payload");
        run("rooted-bypass",make(S[0],"extra-ingress"),"unchanged","closed-entry");
        run("full-owner-compact-copy",make(S[1]),"lowered-one-closed-copy");
        const missing=make(S[1]);
        missing.claims[0].cells.pop();
        run("compact-missing-last-word",missing,"unchanged","immutable-lanes");
        run("compact-prefix-only",make(S[1],"prefix-only"),"unchanged","unclassified-payload");
        console.log("CRT adapter holdout: nine and 33 iterations lowered at both emitted sites; four stock CLI refusals with exact inventory retained");
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
if(require.main===module){
    test();
    if(process.argv.includes("--adapter"))testAdapter();
}
module.exports={make,specs:S};

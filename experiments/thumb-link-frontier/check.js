"use strict";
const a=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),
    os=require("node:os"),cp=require("node:child_process");
const here=path.resolve(__dirname,"../.."),base=process.env.BASELINE_CHECKOUT;
const w=fs.mkdtempSync(path.join(os.tmpdir(),"thumb-link-frontier-"));
const ROM=0x08000000,limit=32;
const {summarize}=require("../../tools/aot-frontier-summary");
function fixture(file,c,v){
    const r=Buffer.alloc(0x400), deep=v==="backward"?0xd0:0x280,
        next=c+4, useful=c+0x14;
    function h(at,n){r.writeUInt16LE(n,at);}
    function word(at,n){r.writeUInt32LE(n>>>0,at);}
    function b(at,to){const d=to-at-4;a.ok(d>=-2048&&d<=2046&&!(d&1));h(at,0xe000|(d>>1&2047));}
    word(0,0xea00002e);r[0xb2]=0x96;
    word(0xc0,v==="untrusted"?0xe59f3000:0xe59fc000);
    word(0xc4,v==="untrusted"?0xe12fff13:0xe12fff1c);word(0xc8,ROM+c+1);
    const delta=deep-c-4;
    h(c,v==="split"?0xf800:0xf000|(delta>>12&2047));
    h(c+2,0xf800|(delta>>1&2047));
    if(v==="suffix-resume")h(next,0xf800);else b(next,useful);
    h(useful,0x4770);
    for(let i=0;i<56;i++)b(deep+2*i,deep+2*i+2);
    b(deep+112,deep+112);
    fs.writeFileSync(file,r);
    return {caller:(ROM+c)|1,resume:(ROM+next)|1,leaf:(ROM+useful)|1,callee:(ROM+deep)|1,site:ROM+c};
}
const flags=["--reserve-direct-frontier","--reserve-direct-frontier-thumb"];
function emit(checkout,toy,scope,extra){
    const gen=path.join(w,scope),report=path.join(w,scope+".json");
    const args=[path.join(checkout,"tools/recompiler.js"),toy,limit,"--profile",
        path.join(here,"tools/profile-empty.json"),"--no-cartridge","--java-dir",gen,"--audit",report,...extra];
    cp.execFileSync(process.execPath,args,{stdio:"pipe"});
    const digest=Object.fromEntries(fs.readdirSync(gen).map(name=>[name,
        require("node:crypto").createHash("sha256").update(fs.readFileSync(path.join(gen,name))).digest("hex")]));
    const keys=[...fs.readFileSync(path.join(gen,"JavaBlock0.java"),"utf8").matchAll(/^case 0x([0-9a-f]+):/mg)]
        .map(m=>parseInt(m[1],16));
    return {report:JSON.parse(fs.readFileSync(report)),digest,keys};
}
try{
    for(const [v,c] of [["forward",0x100],["backward",0x20e],["split",0x124],["suffix-resume",0x130],
            ["untrusted",0x140]]){
        const toy=path.join(w,v+".gba"),k=fixture(toy,c,v);
        const off=emit(here,toy,v+"-off",flags);
        if(base)a.deepEqual(off,emit(base,toy,v+"-baseline",flags));
        const on=emit(here,toy,v+"-on",[...flags,"--reserve-direct-frontier-thumb-returns"]);
        const selected=on.report.boundedDirectFrontier.selected;
        const summary=summarize(on.report).reservedScheduling;
        a.equal(summary.status,"ran");
        a.equal(summary.promotedAttempts,selected.length);
        a.equal(summary.limit,limit);
        a.equal(summary.displacements,null);

        if(v==="forward"||v==="backward"){
            a.equal(off.report.translatedBlocks,limit);a.equal(on.report.translatedBlocks,limit);
            a.ok(!off.keys.includes(k.resume)&&!off.keys.includes(k.leaf));
            a.ok(on.keys.includes(k.resume)&&on.keys.includes(k.leaf));
            a.deepEqual(selected.find(e=>e.key===k.resume),{
                key:k.resume,from:k.caller,site:k.site,kind:"thumb-potential-link-return",admitted:true
            });
            a.ok(selected.some(e=>e.key===k.leaf&&e.from===k.resume&&e.kind==="thumb-encoded-target"));
            const gained=on.keys.filter(i=>!off.keys.includes(i)),lost=off.keys.filter(i=>!on.keys.includes(i));
            a.deepEqual(new Set(gained),new Set([k.resume,k.leaf]));a.equal(lost.length,gained.length);
            console.log(v,{gained,lost});
        }else{
            a.ok(!selected.some(e=>e.kind==="thumb-potential-link-return"));
            a.deepEqual(on.keys,off.keys);
            console.log(v,"no potential return promoted");
        }
    }
    a.throws(()=>emit(here,path.join(w,"forward.gba"),"bad",["--reserve-direct-frontier-thumb-returns"]),
        e=>String(e.stderr).includes("--reserve-direct-frontier-thumb-returns requiere --reserve-direct-frontier-thumb"));
    console.log("THUMB_LINK_FRONTIER_EQUAL_CAP_EXACT_PAIR_NEGATIVES_OK");
}finally{fs.rmSync(w,{recursive:true,force:true});}

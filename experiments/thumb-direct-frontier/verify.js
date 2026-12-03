"use strict";
const a=require("node:assert/strict"),fs=require("node:fs");
const [binary,symbols,capture,audit]=process.argv.slice(2),rom=fs.readFileSync(binary),
    sym=Object.fromEntries(fs.readFileSync(symbols,"utf8").trim().split(/\n/).map(l=>{
        const [k,_,addr]=l.trim().split(/\s+/);return [k,parseInt(addr,16)];
    }));
const graph=JSON.parse(fs.readFileSync(capture,"utf8")),summary=JSON.parse(fs.readFileSync(audit,"utf8")),
    B=0x08000000,end=B+Math.min(graph.erasedTail,rom.length),physicalEnd=B+rom.length;
const h=at=>rom.readUInt16LE(at-B),w=at=>rom.readUInt32LE(at-B);
const halfAt=at=>at>=B+0xc0&&at+2<=end&&!(at&1);
const wordAt=at=>at>=B+0xc0&&at+4<=end&&!(at&3);
const key=e=>e.addr|Number(e.thumb);
const map=new Map(graph.blocks.map(x=>[x.key,x]));
const sx=(n,bits)=>n<<(32-bits)>>(32-bits);
const blpair=at=>halfAt(at)&&halfAt(at+2)&&(h(at)&0xf800)===0xf000&&(h(at+2)&0xf800)===0xf800;
const bltarget=at=>at+4+(sx(h(at)&2047,11)<<12)+((h(at+2)&2047)<<1);
const exactReceipt=(b,e)=>e.auditDirect?.from===b.key&&b.sites.includes(e.auditDirect.site);
function certify(b,e){
    if(!b||!map.has(key(e)))return null;
    if(!(b.key&1)){
        if(!e.thumb||!exactReceipt(b,e)||e.auditRoute?.kind!=="pc-derived"||
            e.auditRoute.condition!==14)return null;
        const bx=e.auditDirect.site,load=bx-4;
        if(!wordAt(load)||!wordAt(bx)||b.sites.indexOf(bx)!==b.sites.indexOf(load)+1||!b.sites.includes(load)||w(bx)!==0xe12fff1c||
            ((w(load)&0xfffff000)>>>0)!==0xe59fc000)return null;
        const pool=load+8+(w(load)&4095);
        if(!wordAt(pool)||pool<bx+4||e.addr<pool+4&&e.addr+2>pool||
            !halfAt(e.addr)||w(pool)!==key(e))return null;
        return {kind:"arm-literal-located-thumb-entry",site:bx,promote:true};
    }
    if(!e.thumb){
        // A possible direct architectural mode change may have no generic
        // auditDirect metadata. Only this exact opcode at the emitted exit
        // has fixed PC semantics; ordinary register BX does not.
        const at=b.sites.at(-1);
        if(!halfAt(at)||h(at)!==0x4778||e.addr!==((at+4)&~3)||!wordAt(e.addr))return null;
        return {kind:"thumb-bx-pc-static-arm-entry",site:at,promote:true};
    }
    if(!halfAt(e.addr))return null;
    if(e.directThumbReturn&&e.local){
        const at=b.sites.at(-1);
        if(!blpair(at)||e.addr!==at+4)return null;
        return {kind:"thumb-potential-bl-return",site:at,promote:true,potential:true};
    }
    if(!exactReceipt(b,e)||e.auditRoute?.kind!=="encoded-target")return null;
    const at=e.auditDirect.site;if(!halfAt(at))return null;
    const op=h(at),cond=op>>>8&15;
    let t,kind;
    if(blpair(at)){t=bltarget(at);kind="thumb-paired-bl";}
    else if((op&0xf800)===0xe000){t=at+4+2*sx(op&2047,11);kind="thumb-b";}
    else if((op&0xf000)===0xd000&&cond<14&&e.auditRoute.condition===cond){
        t=at+4+2*sx(op&255,8);kind="thumb-b-cond";
    }else return null;
    if(t!==e.addr)return null;
    const badEntry=(h(t)&0xf800)===0xf800||(h(t)&0xf800)===0xf000&&!blpair(t);
    // Incoming B is genuinely direct; reserve policy can still decline a
    // suffix or terminal incomplete prefix without inventing closure.
    return {kind,site:at,promote:!badEntry};
}
const keyOf=(n,thumb=true)=>sym[n]|Number(thumb);
const edge=(from,to,fromThumb=true,toThumb=true,val)=>{
    const b=map.get(keyOf(from,fromThumb)),target=keyOf(to,toThumb);
    a.ok(b,from);
    const e=b.successors.find(x=>key(x)===target);
    a.ok(e,`${from} -> ${to}`);
    const proof=certify(b,e);
    if(val)a.deepEqual(proof,val);
    return {b,e,proof};
};
a.equal(graph.entryTarget,sym.boot);
a.equal(edge("boot","thumb_entry",false).proof.kind,"arm-literal-located-thumb-entry");
a.equal(edge("thumb_entry","paired_bl").proof.kind,"thumb-b-cond");
const suffix=edge("thumb_entry","isolated_low").proof;
a.equal(suffix.kind,"thumb-b");a.equal(suffix.promote,false);
a.equal(edge("paired_bl","leaf").proof.kind,"thumb-paired-bl");
a.equal(edge("paired_bl","paired_resume").proof.kind,"thumb-potential-bl-return");
a.equal(edge("paired_bl","paired_resume").e.auditDirect,undefined);
const low=edge("isolated_low","paired_resume");
a.equal(low.proof,null);a.equal(low.b.exit.family,"bl-suffix");
a.equal(certify(low.b,{...low.e,directThumbReturn:true}),null);
a.equal(edge("thumb_bxpc","arm_return",true,false).proof.kind,"thumb-bx-pc-static-arm-entry");
a.equal(edge("thumb_bxpc","arm_return",true,false).e.auditDirect,undefined);
a.equal(edge("arm_return","chooser",false).proof.kind,"arm-literal-located-thumb-entry");
const computed=edge("computed_source","pc_decoy");
a.equal(computed.proof,null);
a.equal(edge("pc_decoy","pc_decoy").proof.kind,"thumb-b");
a.equal(edge("pc_decoy","pc_decoy").proof.promote,true); // authentic local edge, not a reset root
a.equal(certify(computed.b,{...computed.e,auditDirect:{from:computed.b.key,site:sym.computed_pc},
    auditRoute:{kind:"encoded-target"}}),null);
const chooser=map.get(keyOf("chooser"));
a.equal(chooser.exit.site,sym.unknown_pc);a.equal(chooser.exit.kind,"dynamic");
const high=map.get(keyOf("high_at_end"));
a.equal(sym.high_at_end+2,physicalEnd);a.equal(h(sym.high_at_end)&0xf800,0xf000);
a.ok(!blpair(sym.high_at_end));a.equal(high.successors.length,0);
a.deepEqual(high.external,[{site:sym.high_at_end,target:physicalEnd|1,kind:"sequential-past-rom"}]);
a.equal(edge("chooser","high_at_end").proof.promote,false);
const pending=[{key:graph.entryTarget,potential:false}],seen=new Map();
while(pending.length){
    const cur=pending.shift(),b=map.get(cur.key);
    if(seen.has(cur.key))continue;
    seen.set(cur.key,cur.potential);
    for(const e of b.successors){
        const proof=certify(b,e);
        if(proof?.promote)pending.push({key:key(e),potential:cur.potential||!!proof.potential});
    }
}
a.equal(seen.get(keyOf("thumb_entry")),false);
a.equal(seen.get(keyOf("chooser")),true); // reached through paired BL potential return.
a.ok(!seen.has(keyOf("pc_decoy"))&&!seen.has(keyOf("isolated_low"))&&!seen.has(keyOf("high_at_end")));
a.equal(summary.budget,48);a.deepEqual(summary.boundedDirectFrontier.selected,[]);
console.log("PASS reset-rooted ARM literal veneer; Thumb conditional/B/paired BL; potential return; Thumb BX PC back to ARM");
console.log("PASS standalone low and terminal high denied reserve; unresolved MOV PC and decoy never create trust");
console.log("PASS ordinary ARM-only opt-in still makes zero selections in this holdout; no Thumb scheduling implemented");

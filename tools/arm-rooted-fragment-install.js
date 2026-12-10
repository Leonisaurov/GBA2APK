"use strict";

// Closed reset-to-launch diagnostic for a small ARM setup grammar. The DMA3
// idle fact originates only at cold reset; the only admitted DMA trigger is
// a synchronous immediate one-shot with no IRQ, also leaving DMA3 disabled.
// No opaque instructions, loops, alternate entries or BIOS calls are allowed.
const {createHash}=require("node:crypto");
const {extract}=require("./arm-interleaved-dma3-halfword");
const {prove}=require("./aot-fragmented-wram-install");
const B=0x08000000,LIMIT=0x4000;
const fail=reason=>({status:"indeterminate",reason,admission:false});
const intersects=(a,n,b,m)=>a<b+m&&b<a+n;
function inspect(rom,{romSha256,owners,destination,bytes,thumbBl}={}){
    if(!Buffer.isBuffer(rom)||rom.length<0xc4||rom.length>LIMIT||rom[0xb2]!==0x96||
        !Array.isArray(owners)||!owners.length||owners.length>32||
        createHash("sha256").update(rom).digest("hex")!==romSha256)return fail("input");
    const fit=(a,n)=>Number.isSafeInteger(a)&&Number.isSafeInteger(n)&&a>=B+0xc0&&n>0&&a+n<=B+rom.length;
    const word=a=>rom.readUInt32LE(a-B),aligned=(a,n)=>fit(a,n)&&a%4===0;
    // The caller independently authenticates these immutable owners; raw
    // DMA literals never create or expand a claim.
    const ids=new Set(),bound=[];
    for(const o of owners){
        if(o?.provenance!=="attested-immutable-rom-owner"||typeof o.id!=="string"||
           !o.id||o.id.length>64||ids.has(o.id)||!fit(o.source,o.bytes)||
           bound.some(p=>intersects(o.source,o.bytes,p.source,p.bytes)))return fail("owner-shape");
        ids.add(o.id);bound.push({...o});
    }
    const branch=(pc,op)=>pc+8+4*((op<<8)>>8);
    const reset=word(B);
    if((reset>>>24)!==0xea)return fail("reset-shape");
    const entry=branch(B,reset),code=new Map(),literalPool=new Set(),ops=[];
    const pending=[entry],seen=new Set();
    let launch=null;
    function literal(pc){
        if(!aligned(pc,4))return null;
        const op=word(pc),reg=(op>>>12)&15;
        if(((op&0xff7f0000)>>>0)!==0xe51f0000||reg===15)return null;
        const a=pc+8+((op&0x800000)?1:-1)*(op&0xfff);
        return aligned(a,4)?{reg,a,value:word(a)}:null;
    }
    function admit(start,width,edges,effects=[],lits=[],extra=null){
        const end=start+width;
        if(!aligned(start,width)||edges.some(to=>to<end||!aligned(to,4)))return false;
        for(let i=start;i<end;i+=4)if(code.has(i))return false;
        for(let i=start;i<end;i+=4)code.set(i,start);
        for(const x of lits)literalPool.add(x.a);
        ops.push({start,end,edges,effects,...extra});pending.push(...edges);
        return true;
    }
    for(let i=0;i<pending.length;i++){
        const pc=pending[i];
        if(seen.has(pc))continue;
        if(seen.size>=128||!aligned(pc,4))return fail("bounded-arm-graph");
        seen.add(pc);
        const op=word(pc),l=literal(pc);
        if((op>>>24)===0xea){
            if(!admit(pc,4,[branch(pc,op)]))return fail("branch-edge");
        }else if(l?.value===0x04000130&&aligned(pc,16)&&
            word(pc+4)===((0xe1d010b0|(l.reg<<16))>>>0)&&word(pc+8)===0xe3110001&&
            (word(pc+12)>>>24)===0x0a){
            // Input may independently select either successor; both are rooted.
            if(!admit(pc,16,[pc+16,branch(pc+12,word(pc+12))],[],[l]))return fail("selector-edge");
        }else if(l?.value===0x040000d4){
            const receipt=extract(rom,pc,{
                attestPath:()=>({rooted:true,noInteriorEntry:true,dma3Idle:true}),
                attestOwner:({source,bytes:n})=>bound.find(o=>source>=o.source&&source+n<=o.source+o.bytes)
            });
            // The callbacks are provisional until all reachable instructions
            // and edges are checked below. No receipt can escape on refusal.
            if(receipt.status!=="proved-receipt")return fail("dma-"+receipt.reason);
            if(!admit(pc,28,[pc+28],[receipt.effect],receipt.path.literals.map(x=>({a:x.address}))))
                return fail("dma-entry-overlap");
        }else if(l&&l.value>=0x02000000&&l.value<0x04000000&&aligned(pc,12)&&
            ((word(pc+4)&0xfffff000)>>>0)===0xe3a01000&&
            word(pc+8)===((0xe5c01000|(l.reg<<16))>>>0)&&l.reg!==1){
            if(!admit(pc,12,[pc+12],[{kind:"write",site:pc+8,destination:l.value,bytes:1}],[l]))
                return fail("byte-write");
        }else if(l?.reg===6&&aligned(pc,16)){
            const target=literal(pc+4),key=target?.value;
            if(launch||!target||target.reg===6||!(key&1)||
                word(pc+8)!==((0xe12fff10|target.reg)>>>0)||l.value!==pc+12||
                word(pc+12)!==0xeafffffe)return fail("arm-launch");
            launch={at:pc,launchKey:key,returnAddress:l.value};
            if(!admit(pc,12,[],[],[l,target],{launch:{key,provenance:"attested-decoded-thumb-launch"}})||
                code.has(l.value))return fail("launch-overlap");
            // The exact return self-loop is classified but outside the
            // cut at BX. No assertion is made about RAM payload behavior.
            code.set(l.value,l.value);
        }else return fail("unsupported-arm-instruction");
    }
    if(!launch)return fail("no-launch");
    if(pending.some(pc=>code.get(pc)!==pc||pc===launch.returnAddress))return fail("interior-entry");
    for(const pc of literalPool)if(code.has(pc))return fail("code-literal-overlap");
    const roles=new Uint8Array(rom.length);
    function mark(a,n,role){
        for(let i=a-B;i<a-B+n;i++){if(roles[i])return false;roles[i]=role;}
        return true;
    }
    for(const pc of code.keys())if(!mark(pc,4,1))return fail("role-code");
    for(const pc of literalPool)if(!mark(pc,4,2))return fail("role-literal");
    for(const o of bound)if(!mark(o.source,o.bytes,3))return fail("role-owner-conflict");
    for(let i=0xc0;i<rom.length;i++)if(!roles[i]&&rom[i]!==0xff)return fail("unclassified-byte");
    // The witness describes one image window, not permission to make
    // arbitrary mirrors architectural entry points. Rebase that entire
    // window onto BX's original virtual address before decoding any BL.
    // The underlying lane join separately checks physical image identity.
    if(!Number.isSafeInteger(destination)||destination<0x02000000||destination>=0x04000000||
        destination%2||!Number.isSafeInteger(bytes)||bytes<4||bytes>256||
        !Array.isArray(thumbBl)||!thumbBl.length||thumbBl.length>16)
        return fail("virtual-image-shape");
    const virtualStart=launch.launchKey-1,virtualEnd=virtualStart+bytes;
    if(virtualStart<0x02000000||virtualEnd>0x04000000)return fail("virtual-launch-range");
    const inside=(addr,n)=>Number.isSafeInteger(addr)&&addr%2===0&&
        addr>=destination&&addr+n<=destination+bytes;
    const rebased=[];
    for(const w of thumbBl){
        if(!inside(w?.address,4)||!Number.isSafeInteger(w?.target)||w.target%2!==1||
            !inside(w.target-1,2))return fail("virtual-witness-window");
        rebased.push({address:virtualStart+(w.address-destination),
            target:virtualStart+(w.target-1-destination)+1});
    }
    const result=prove(rom,{complete:true,roots:[entry],blocks:ops,owners:bound},
        {destination,bytes,thumbBl:rebased,at:launch.at,launchKey:launch.launchKey});
    return result.admission===false&&result.status==="composed-image-at-attested-launch"?
        {...result,virtualStart,virtualEnd,launchSite:launch.at+8,returnAddress:launch.returnAddress}:
        result;
}
module.exports={inspect};

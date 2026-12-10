"use strict";

// Validate submitted, independently attested data claims. This cannot find
// owners, certify an attestation, or grant ROM/Java emission permissions.
const BASE=0x08000000, WINDOW=0x02000000, LIMIT=32768;
const TYPE=new Set(["immutable-copy-source","immutable-descriptor","immutable-table"]);
const int=Number.isSafeInteger;
const wordWidth=w=>w===1||w===2||w===4;
const label=s=>typeof s==="string"&&s.length>0&&s.length<=128;

function location(a,n){
    if(!int(a)||!int(n)||n<=0||a<BASE||a>=0x0d000000||n>0x0d000000-a)return null;
    const bank=Math.floor((a-BASE)/WINDOW),base=BASE+bank*WINDOW;
    if(n>base+WINDOW-a)return null;  // never straddle physical wrap
    return {bank,offset:a-base};
}
function buildLedger(rom,{claims,protectedSpans=[]}={}){
    if(!Buffer.isBuffer(rom)||rom.length>WINDOW||rom.length<=0xc0||
       !Array.isArray(claims)||!Array.isArray(protectedSpans)||
       claims.length>1024||protectedSpans.length>1024)throw Error("ledger input");
    const fit=(loc,n)=>loc&&loc.offset>=0xc0&&n<=rom.length-loc.offset;
    const read=(o,w)=>rom.readUIntLE(o,w),owners=new Map(),lanes=new Map(),denials=new Set();
    let aggregate=0;
    for(const c of claims){
        if(!c||!label(c.id)||owners.has(c.id)||!label(c.owner)||!TYPE.has(c.type)||
           !Array.isArray(c.cells)||!Array.isArray(c.aliases??[]))throw Error("typed claim");
        const aliases=new Set(c.aliases??[]);
        if(aliases.size!==(c.aliases??[]).length||[...aliases].some(x=>x!==1&&x!==2))
            throw Error("explicit aliases");
        const from=location(c.start,c.bytes);
        if(!fit(from,c.bytes)||from.bank!==0||(aggregate+=c.bytes)>LIMIT||
           !c.cells.length||c.cells.length>c.bytes*2)throw Error("claim interval");
        const values=new Map();
        let witnessed=0;
        for(const cell of c.cells){
            const {address,width,value}=cell??{};
            if(!wordWidth(width)||(witnessed+=width)>c.bytes*8||!int(value)||value<0||
               value>=2**(width*8)||!int(address)||address%width)throw Error("claim cell shape");
            const at=location(address,width);
            if(!fit(at,width)||at.bank!==0&&!aliases.has(at.bank)||at.offset<from.offset||
               at.offset+width>from.offset+c.bytes)throw Error("claim cell location");
            if(read(at.offset,width)!==value)throw Error("claim cell original bytes");
            for(let i=0;i<width;i++)values.set(at.offset+i,(value>>>(8*i))&255);
        }
        if(values.size!==c.bytes)throw Error("incomplete claim interval");
        const owner={id:c.id,owner:c.owner,type:c.type,aliases,offset:from.offset,end:from.offset+c.bytes};
        owners.set(c.id,owner);
        for(const [lane,value] of values){
            const prev=lanes.get(lane);
            if(prev&&(prev.owner!==c.owner||prev.type!==c.type||prev.value!==value))denials.add(lane);
            else if(!prev)lanes.set(lane,{owner:c.owner,type:c.type,value});
        }
    }
    // External independently attested intervals (code, literals, a different
    // resource owner, etc.) can veto a data lane through any physical mirror.
    const guarded=protectedSpans.map(s=>{
        const at=location(s?.start,s?.bytes);
        if(!fit(at,s?.bytes))throw Error("protected interval");
        return {start:at.offset,end:at.offset+s.bytes};
    });
    for(const lane of lanes.keys())if(guarded.some(r=>lane>=r.start&&lane<r.end))denials.add(lane);
    return Object.freeze({
        claimCount:owners.size, conflictedBytes:denials.size,admission:false,
        inspect(id,address,width){
            const c=owners.get(id);
            if(!c)return {status:"unknown-owner"};
            if(!wordWidth(width)||!int(address)||address%width)return {status:"read-shape"};
            const at=location(address,width);
            if(!at||!fit(at,width))return {status:"read-location"};
            if(at.bank!==0&&!c.aliases.has(at.bank))return {status:"unattested-mirror"};
            if(at.offset<c.offset||at.offset+width>c.end)return {status:"outside-owner"};
            let value=0;
            for(let i=0;i<width;i++){
                const lane=at.offset+i;
                if(denials.has(lane))return {status:"physical-conflict"};
                value|=lanes.get(lane).value<<(8*i);
            }
            return {status:"consistent",owner:c.owner,type:c.type,address:BASE+at.offset,value:value>>>0};
        }
    });
}
module.exports={buildLedger};

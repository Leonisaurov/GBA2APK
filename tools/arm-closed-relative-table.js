"use strict";

const {findRooted}=require("./arm-relative-destination-table");
const {buildLedger}=require("./typed-immutable-rom-ledger");
const B=0x08000000, HEADER=0xc0, LIMIT=0x4000;
const mask=(x,m)=>(x&m)>>>0;
const ror=(x,n)=>((x>>>n)|(x<<((32-n)&31)))>>>0;

// Cold-reset diagnostic only: assumes GBA reset defaults (DMA/IRQ inactive)
// and no host writes. The closed guest path contains no MMIO writes, BIOS
// calls or opaque continuations, so it cannot enable asynchronous writers.
// No claims from a profile, trace, external CFG or guest addresses are used.
function inspect(rom){
    if(!Buffer.isBuffer(rom)||rom.length<HEADER+4||rom.length>LIMIT||rom.length%4)
        return null;
    const w=p=>rom.readUInt32LE(p);
    const reset=w(0), begin=8+4*((reset<<8)>>8);
    const word=p=>p>=HEADER&&p%4===0&&p+4<=rom.length;
    if(mask(reset,0xff000000)!==0xea000000||!word(begin))return null;
    const candidates=[];
    for(let n=2;n<=16;n++){
        const site=begin+4*(2*n+4);
        if(!word(site))break;
        if((w(site-12)&0xfff)!==n-1)continue;
        const mov=w(begin),table=ror(mov&255,2*((mov>>>8)&15)),claims=[];
        const sourceClaims=new Map();
        for(let i=0;i<n;i++){
            const p=begin+4+8*i,op=w(p),literal=p+8+((op&0x800000)?1:-1)*(op&0xfff);
            if(!word(literal)){claims.length=0;break;}
            if(sourceClaims.has(B+literal))continue;
            const id="literal-"+i,address=B+literal;
            sourceClaims.set(address,id);
            claims.push({id,owner:id,type:"immutable-table",start:address,bytes:4,
                cells:[{address,width:4,value:w(literal)}]});
        }
        if(!claims.length)continue;
        // Provisional ownership has no authority unless every byte passes
        // independent role accounting against the verified rooted graph.
        const proof=findRooted(rom,{ledger:buildLedger(rom,{claims}),sourceClaims,
            stable:{from:B+begin,to:B+site,table,bytes:n*4,noAsyncGuestMutation:true}});
        if(!proof||proof.site!==B+site)continue;
        const roles=new Map([[0,"reset"]]);
        let conflict=false;
        for(const {from} of proof.edges){
            if(from===B)continue;
            const p=from-B;
            if(!word(p)||roles.has(p)){conflict=true;break;}
            roles.set(p,"arm");
        }
        for(const [address] of sourceClaims){
            const p=address-B;
            if(roles.has(p)){conflict=true;break;}
            roles.set(p,"literal");
        }
        if(conflict)continue;
        for(let p=HEADER;p<rom.length;p+=4){
            if(roles.has(p))continue;
            if(w(p)!==0xffffffff){conflict=true;break;}
            roles.set(p,"erased");
        }
        if(conflict)continue;
        const inventory=[{start:B,bytes:4,role:"reset"},{start:B+4,bytes:HEADER-4,role:"header"}];
        for(let p=HEADER;p<rom.length;p+=4){
            const role=roles.get(p),previous=inventory[inventory.length-1];
            if(previous.role===role)previous.bytes+=4;
            else inventory.push({start:B+p,bytes:4,role});
        }
        candidates.push(Object.freeze({...proof,roles:Object.freeze(inventory.map(Object.freeze))}));
    }
    return candidates.length===1?candidates[0]:null;
}
module.exports={inspect};

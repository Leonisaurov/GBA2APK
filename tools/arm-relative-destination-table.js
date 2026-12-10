"use strict";

// Diagnose a closed ARM initializer/dispatch corridor. This module neither
// invents root/ownership/machine-state facts nor authorizes emission.
const B=0x08000000, WINDOW=0x02000000, MAX=16;
const u=x=>x>>>0;
const span=(start,end,x,n)=>x<end&&start<x+n;
const fit=(a,end)=>Number.isSafeInteger(a)&&a>=B+0xc0&&a%4===0&&a+4<=end;
const signed24=n=>(n<<8)>>8;
const ror=(n,k)=>u((n>>>k)|(n<<((32-k)&31)));
function inspect(rom,site,{ingress,stable,ledger,sourceClaims}={}){
    if(!Buffer.isBuffer(rom)||rom.length>WINDOW||!fit(site,B+rom.length)||
        ingress?.complete!==true||ingress.resetRooted!==true||ingress?.root!==B||!(ingress.from instanceof Map)||
        ledger?.admission!==false||typeof ledger.inspect!=="function"||
        !(sourceClaims instanceof Map))return null;
    const end=B+rom.length,w=a=>rom.readUInt32LE(a-B);
    if(!fit(site-12,end))return null;
    const cmp=w(site-12),bhi=w(site-8),load=w(site-4),add=w(site);
    if(u(cmp&0xfff0f000)!==0xe3500000||(cmp&0xfff)>=MAX||
        u(bhi&0xff000000)!==0x8a000000)return null;
    const count=(cmp&0xfff)+1,index=(cmp>>>16)&15,base=(load>>>16)&15,result=(load>>>12)&15;
    if(count<2||Math.max(index,base,result)>=13||new Set([index,base,result]).size!==3||
        load!==u(0xe7900100|(base<<16)|(result<<12)|index)||
        add!==u(0xe08ff000|result))return null;
    const begin=site-4*(2*count+4),fallback=site+4*signed24(bhi&0xffffff);
    if(!fit(begin,end)||!fit(fallback,end)||span(begin,site+4,fallback,4)||
        ingress.from.size!==1+(site-begin)/4||
        !Number.isSafeInteger(ingress.entryPredecessor))return null;
    const prev=ingress.entryPredecessor;
    if(span(begin,site+4,prev,4)||prev!==B&&!fit(prev,end))return null;
    // The external witness attests global exhaustiveness. Independently
    // verify each local predecessor and the actual encoded entry branch.
    const branch=w(prev);
    if(u(branch&0xff000000)!==0xea000000||
        prev+8+4*signed24(branch&0xffffff)!==begin)return null;
    for(let pc=begin;pc<=site;pc+=4){
        const incoming=ingress.from.get(pc);
        if(!(incoming instanceof Set)||incoming.size!==1||
            !incoming.has(pc===begin?prev:pc-4))return null;
    }
    const mov=w(begin);
    if(u(mov&0xfffff000)!==u(0xe3a00000|(base<<12)))return null;
    const table=ror(mov&255,2*((mov>>>8)&15)), bytes=count*4;
    if(table%4!==0||![[0x02000000,0x02040000],[0x03000000,0x03007ffc]]
        .some(([lo,hi])=>table>=lo&&table+bytes<=hi)||
        stable?.from!==begin||stable?.to!==site||stable?.table!==table||stable?.bytes!==bytes||
        stable?.noAsyncGuestMutation!==true)return null;
    const entries=[], sources=new Set();
    for(let slot=0;slot<count;slot++){
        const pos=begin+4+slot*8,ldr=w(pos),str=w(pos+4),scratch=(ldr>>>12)&15;
        if(scratch>=13||scratch===base||scratch===index||
            u(ldr&0xff7ff000)!==u(0xe51f0000|(scratch<<12))||
            str!==u(0xe5800000|(base<<16)|(scratch<<12)|(slot*4)))return null;
        const literal=pos+8+((ldr&0x800000)?1:-1)*(ldr&0xfff);
        if(!fit(literal,end)||span(begin,site+4,literal,4)||literal===fallback)return null;
        const claim=sourceClaims.get(literal);
        if(typeof claim!=="string"||!claim)return null;
        const raw=w(literal),data=ledger.inspect(claim,literal,4);
        if(data?.status!=="consistent"||data.type!=="immutable-table"||
            data.address!==literal||data.value!==raw)return null;
        const target=u(site+8+raw);
        if(!fit(target,end)||span(begin,site+4,target,4))return null;
        entries.push(Object.freeze({slot,literal,offset:raw|0,target}));
        sources.add(literal);
    }
    if(sourceClaims.size!==sources.size||sources.has(prev)||entries.some(e=>sources.has(e.target)))return null;
    return Object.freeze({admission:false,begin,site,fallback,table,bytes,index,state:"ARM",
        entries:Object.freeze(entries),targets:Object.freeze([...new Set(entries.map(e=>e.target))])});
}
// Recognize a bounded closed reset-rooted family, without trusting an
// externally listed CFG. Ownership and exclusion of asynchronous effects
// are still independently attested facts. Unknown ARM/Thumb effects reject.
function findRooted(rom,{stable,ledger,sourceClaims}={}){
    const LIMIT=64;
    if(!Buffer.isBuffer(rom)||rom.length>WINDOW||rom.length<0xc4)return null;
    const end=B+rom.length,w=a=>rom.readUInt32LE(a-B);
    const reset=w(B);
    if(u(reset&0xff000000)!==0xea000000)return null;
    const begin=B+8+4*signed24(reset&0xffffff);
    if(!fit(begin,end))return null;
    let proof=null;
    for(let count=2;count<=MAX;count++){
        const site=begin+4*(2*count+4);
        if(!fit(site,end))break;
        // Only consider an exact candidate after this many paired stores.
        // inspect checks the actual count, all producers and every local edge.
        if((w(site-12)&0xfff)!==count-1)continue;
        const from=new Map();
        for(let pc=begin;pc<=site;pc+=4)from.set(pc,new Set([pc===begin?B:pc-4]));
        const p=inspect(rom,site,{stable,ledger,sourceClaims,
            ingress:{root:B,complete:true,resetRooted:true,entryPredecessor:B,from}});
        if(p){if(proof)return null;proof=p;}
    }
    if(!proof)return null;
    const literals=new Set(proof.entries.map(x=>x.literal));
    const outside=[proof.fallback,...proof.targets], tail=new Map();
    while(outside.length){
        const pc=outside.pop();
        if(tail.has(pc))continue;
        if(tail.size>=LIMIT||!fit(pc,end)||literals.has(pc)||
            span(begin,proof.site+4,pc,4))return null;
        const nw=w(pc), cond=nw>>>28;
        let edges;
        if(cond<15&&u(nw&0x0f000000)===0x0a000000){
            const dest=pc+8+4*signed24(nw&0xffffff);
            edges=cond===14?[dest]:[pc+4,dest];
        }else if(u(nw&0xffff0000)===0xe3a00000&&((nw>>>12)&15)<13){
            // Only unconditional immediate MOV without flags is transparent.
            edges=[pc+4];
        }else return null;
        tail.set(pc,Object.freeze(edges));
        outside.push(...edges);
    }
    // Entry, established contiguous corridor, BHI fallthrough/taken, ADD
    // destinations and every terminal continuation are now explicit.
    const edges=[Object.freeze({from:B,to:Object.freeze([begin])})];
    for(let pc=begin;pc<=proof.site;pc+=4)edges.push(Object.freeze({from:pc,
        to:Object.freeze(pc===proof.site?proof.targets:pc===proof.site-8?
            [pc+4,proof.fallback]:[pc+4])}));
    for(const [from,to] of tail)edges.push(Object.freeze({from,to}));
    return Object.freeze({...proof,root:B,edges:Object.freeze(edges)});
}
module.exports={inspect,findRooted};

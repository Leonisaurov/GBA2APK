"use strict";

// Exact cold-reset prefix of ARMv4T scalar stores. This derives original
// initial values, not ownership of general WRAM, absence of later writes,
// permission to execute data, or a runtime decoder. The graph that consumes
// this receipt must resume at the selector and account for every later edge
// and physical write before reusing its donor facts.
const {createHash}=require("node:crypto");
const B=0x08000000,MAX_ROM=0x4000,MAX_WRITES=128;
const proofs=new WeakMap();
const int=Number.isSafeInteger;
const u32=x=>int(x)&&x>=0&&x<=0xffffffff;
const no=reason=>Object.freeze({status:"indeterminate",reason,admission:false});
const hash=bytes=>createHash("sha256").update(bytes).digest("hex");
function physical(a,bytes){
    if(!u32(a)||!int(bytes)||bytes<1||a<0x02000000||a>=0x04000000||a%2)return null;
    const w=a>=0x03000000,mask=w?0x7fff:0x3ffff,offset=a&mask,limit=w?0x7ffc:0x40000;
    return offset+bytes<=limit?(w?0x03000000:0x02000000)+offset:null;
}
function inspect(rom){
    if(!Buffer.isBuffer(rom)||rom.length<0xe0||rom.length>MAX_ROM||rom[0xb2]!==0x96)return no("image");
    const fit=(a,n)=>u32(a)&&a>=B+0xc0&&a%4===0&&a+n<=B+rom.length;
    const word=pc=>rom.readUInt32LE(pc-B);
    const reset=word(B);
    if(reset>>>24!==0xea)return no("reset");
    const branch=(pc,op)=>pc+8+4*((op<<8)>>8);
    const start=branch(B,reset);
    if(!fit(start,4))return no("entry");
    const literal=(pc)=>{
        if(!fit(pc,4))return null;
        const op=word(pc),reg=(op>>>12)&15;
        if(((op&0xff7f0000)>>>0)!==0xe51f0000||reg>=13)return null;
        const slot=pc+8+((op&0x800000)?1:-1)*(op&0xfff);
        return fit(slot,4)?{reg,slot,value:word(slot)}:null;
    };
    const records=[],initialized=new Map(),literalPool=new Set();
    let pc=start, selector=null;
    while(fit(pc,4)&&pc-start<=4096){
        const base=literal(pc);
        if(!base)return no("base-producer");
        if(base.value===0x04000130){
            if(!fit(pc,16)||!records.length)return no("selector-shape");
            const load=word(pc+4),status=(load>>>12)&15;
            if(load!==((0xe1d000b0|base.reg<<16|status<<12)>>>0)||status>=13||
               word(pc+8)!==((0xe3100001|status<<16)>>>0)||(word(pc+12)>>>24)!==0x0a)
                return no("selector-shape");
            const taken=branch(pc+12,word(pc+12)), next=pc+16;
            if(!fit(taken,4)||!fit(next,4)||taken<next||taken===next)return no("selector-edge");
            literalPool.add(base.slot);
            selector={at:pc,conditional:pc+12,taken,fallthrough:next};
            break;
        }
        if(physical(base.value,2)===null)return no("base-wram");
        literalPool.add(base.slot);
        pc+=4;
        let seen=0;
        while(fit(pc,8)){
            const v=literal(pc),store=word(pc+4);
            if(((store&0xfff000f0)>>>0)!==0xe1c000b0)break;
            if(!v||v.reg===base.reg||((store>>>16)&15)!==base.reg||((store>>>12)&15)!==v.reg)
                return no("store-registers");
            const imm=((store>>>4)&0xf0)|(store&15), raw=base.value+imm, lane=physical(raw,2);
            if(lane===null||(raw>>>24)!==(base.value>>>24))return no("store-wram");
            if(initialized.has(lane)||records.length>=MAX_WRITES)return no("store-overlap-or-limit");
            const row=Object.freeze({site:pc+4,raw,physical:lane,value:v.value&0xffff,
                sourceLiteral:v.slot,baseLiteral:base.slot});
            initialized.set(lane,row);records.push(row);literalPool.add(v.slot);
            pc+=8;seen++;
        }
        if(!seen)return no("store-empty");
    }
    if(!selector)return no("open-prefix");
    // Include the actual selector bundle for roles and branch checks, but
    // leave it to the caller as a required resume point in its CFG.
    if([...literalPool].some(a=>(a>=start&&a<selector.fallthrough)||
        a===selector.taken||a===selector.fallthrough))return no("literal-code-overlap");
    const result=Object.freeze({status:"proved-reset-wram-donors",admission:false,
        imageSha256:hash(rom),start,resume:pc,selector:Object.freeze(selector),
        roles:Object.freeze({code:Object.freeze([
            Object.freeze({start:B,bytes:4}),Object.freeze({start,bytes:selector.fallthrough-start})
        ]),literals:Object.freeze([...literalPool].sort((a,b)=>a-b))}),
        stores:Object.freeze(records)});
    proofs.set(result,initialized);
    return result;
}
function snapshot(proof,source,count){
    const present=proofs.get(proof);
    if(!present||!int(count)||count<1||count>MAX_WRITES)return no("snapshot-input");
    const start=physical(source,count*2);
    if(start===null)return no("snapshot-window");
    const values=Buffer.alloc(count*2),storeSites=[];
    for(let j=0;j<count;j++){
        const row=present.get(start+2*j);
        if(!row)return no("snapshot-hole");
        values.writeUInt16LE(row.value,2*j);storeSites.push(row.site);
    }
    const half=values.readUInt16LE(values.length-2);
    // Digest/last bus word only. This is not a runtime payload and does
    // not assert that arbitrary later guest code preserves these bytes.
    return Object.freeze({status:"proved-initial-donor",admission:false,source,physical:start,count,
        lastLatch:(half|(half<<16))>>>0,beatSha256:hash(values),storeSites:Object.freeze(storeSites)});
}
module.exports={inspect,snapshot};

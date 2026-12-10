"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs");
const ROM=0x08000000,bytes=fs.readFileSync(process.argv[2]);
const s=Object.fromEntries(fs.readFileSync(process.argv[3],"utf8").trim().split(/\n/).map(line=>{
    const [addr,,n]=line.trim().split(/\s+/);return [n,parseInt(addr,16)-ROM];
}));
function prove(b){
    const h=p=>b.readUInt16LE(p),w=p=>b.readUInt32LE(p);
    const fit=(p,n)=>p>=0xc0&&p+n<=b.length;
    const seq=(p,a)=>fit(p,a.length*2)&&a.every((op,i)=>h(p+i*2)===op);
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)>>>8)!==(0x48|r))return null;
        const q=((p+4)&~3)+4*(h(p)&255);
        return fit(q,4)?w(q):null;
    };
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const canonical=(p,n)=>p!==null&&(p&3)===0&&p>=0x03000000&&n<=0x03007f00-p;
    const t=s.copy_tuple,src=lit(t,1),slot=lit(t+2,2),end=lit(t+4,4),len=end-slot;
    if(!canonical(slot,4)||src!==ROM+s.initialized||!Number.isInteger(len)||len<8||(len&3)||
        !canonical(slot,len)||!fit(src-ROM,len)||bl(t+6)!==s.copy_words||
        !seq(s.copy_words,[0xc901,0xc201,0x42a2,0xd1fb,0x4770]))return null;
    const g=s.get_ctx,a=s.independent_ctx,r=s.context_readback;
    // Two proven ways to reach the same object, not just two uses
    // of the same pointer: through the copied pointer and through
    // an independent absolute-address reader of mutable errno.
    if(a===g||lit(g,3)!==slot||!seq(g+2,[0x6818,0x4770])||
        bl(t+10)!==g||!seq(t+14,[0x6030,0x6801,0x6071,0x2119,0x6001])||
        r!==t+24||bl(r)!==a||!seq(r+4,[0x60b0])||
        !seq(a+2,[0x6818,0x4770]))return null;
    const independent=lit(a,3),target=w(src-ROM);
    if(!canonical(independent,4)||target!==independent||
        target<slot+4||target>end-4)return null;
    // Explicit fixture root, not deduced from the pointer payload.
    // A scoped proof has a named context-start record, not any random
    // aligned interior location used by another reader.
    if(independent!==s.C+ROM)return null;
    const initialContextOffset=target-slot;
    if(w(src-ROM+initialContextOffset)!==0)return null; // fixture errno contract only
    return {slot,target,src,bytes:4};
}
const g=prove(bytes);
assert.deepEqual(g,{slot:0x03001280,target:0x03001288,src:ROM+s.initialized,bytes:4});
const cell=p=>((p+4)&~3)+4*(bytes.readUInt16LE(p)&255);
const changeBl=(p,target)=>(b=>{
    const delta=target-p-4;b.writeUInt16LE(0xf000|((delta>>12)&2047),p);
    b.writeUInt16LE(0xf800|((delta>>1)&2047),p+2);
});
const bad=[
    x=>x.writeUInt32LE(g.slot,s.initialized),                    // cycle
    x=>x.writeUInt32LE(g.target+4,s.initialized),                // interior
    x=>x.writeUInt32LE(g.target+0x8000,s.initialized),           // noncanonical mirror
    x=>x.writeUInt32LE(0x02003000,s.initialized),                // escape
    x=>x.writeUInt32LE(g.slot,cell(s.independent_ctx)),         // other object's observer
    changeBl(s.context_readback,s.get_ctx),                    // second use of same pointer, no new evidence
    x=>x.writeUInt16LE(0x6848,s.independent_ctx+2),              // incorrect reader register/lane
    x=>x.writeUInt16LE(0x6041,s.copy_tuple+22),                  // errno not same context field
    x=>x.writeUInt32LE(g.target,cell(s.copy_tuple+4)),           // target outside copy
    x=>{x.writeUInt32LE(g.target+4,s.initialized);x.writeUInt32LE(g.target+4,cell(s.independent_ctx));}, // both moved to interior
];
for(const m of bad){const b=Buffer.from(bytes);m(b);assert.equal(prove(b),null);}
const opaque=Buffer.from(bytes);opaque.writeUInt32LE(0xffffffff,s.initialized+4);
for(let i=0;i<3;i++)opaque.writeUInt32LE(0xffffffff,s.initialized+12+4*i);
assert.deepEqual(prove(opaque),g,"pointer proof grants none of the opaque or stream bytes");
console.log("PASS pointer-only identity via independent observer; aliases, interior/cycle/escape and dependent observer refused");

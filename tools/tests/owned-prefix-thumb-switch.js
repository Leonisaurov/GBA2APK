"use strict";
const assert=require("node:assert/strict"),{inspect}=require("../local-thumb-dispatch");
const R=0x08000000;
for(const [p,count,n,rd,base] of [[0x342,5,5,0,1],[0x4c0,4,6,2,4]]){
    const b=Buffer.alloc(0xa00),h=(a,v)=>b.writeUInt16LE(v,a),w=(a,v)=>b.writeUInt32LE(v>>>0,a),
        pcLiteral=(a,r,slot)=>h(a,0x4800|r<<8|((slot-((a+4)&~3))>>>2)),
        next=p+4,first=(next+3)&~3,pool=first+4*count,table=pool+4,end=table+4*n,fall=end+2*n+8,
        selector=rd,loads=[],targets=[];
    for(let i=0;i<count;i++){
        const site=p-88+4*i,slot=first+4*i;
        pcLiteral(site,(i+1)&7,slot);
        w(slot,0x02001230+0x106*i);
        loads.push({site,slot});
    }
    h(p-14,0x0600|(selector<<3)|selector);h(p-12,0x0e00|(selector<<3)|selector);
    h(p-10,0x2800|(selector<<8)|(n-1));h(p-8,0xd800|((fall-p+4)/2));
    h(p-6,0x0080|(selector<<3)|rd);pcLiteral(p-4,base,pool);
    h(p-2,0x1800|(base<<6)|(rd<<3)|rd);h(p,0x6800|(rd<<3)|rd);h(p+2,0x4687|(rd<<3));
    w(pool,R+table);
    for(let i=0;i<n;i++){const x=end+i*2;w(table+4*i,R+x);h(x,0x4770);targets.push(R+x);}
    h(fall,0x4770);
    const receipt={loads};
    assert.equal(inspect(b,p),null);
    assert.deepEqual(inspect(b,p,receipt),{rd,table:R+table,targets,fallback:R+fall,unprovedTransferEntry:true,effectiveReadOnMiss:true});
    for(const r of [{loads:loads.slice(1)}, {loads:[...loads,null]}, {loads:[...loads,loads[0]]},
        {loads:[{...loads[0],slot:first+2},...loads.slice(1)]},
        {loads:[{...loads[0],site:p-4},...loads.slice(1)]},
        {loads:[{...loads[0],slot:pool},...loads.slice(1)]},
        {loads:[{...loads[0],site:loads[0].site-2},...loads.slice(1)]}])
        assert.equal(inspect(b,p,r),null);
    for(const edit of [
        x=>x.writeUInt16LE(0x4600,p-14), x=>x.writeUInt16LE(0x0dc0,p-12),
        x=>x.writeUInt16LE(0xdc00|((fall-p+4)/2),p-8),
        x=>x.writeUInt16LE(x.readUInt16LE(loads[0].site)+1,loads[0].site),
        x=>x.writeUInt32LE(R+first,table),x=>x.writeUInt32LE(R+pool,pool),
        x=>x.writeUInt32LE(R+first+2,table),
    ]){const reject=Buffer.from(b);edit(reject);assert.equal(inspect(reject,p,receipt),null);}
    if(first!==next){
        const unaligned=Buffer.from(b);unaligned.writeUInt16LE(0x4800,next);
        assert.equal(inspect(unaligned,p,receipt),null);
    }
}
console.log("PASS two relocated receipt-partitioned switches, default unchanged, malformed receipts and unsafe targets rejected");

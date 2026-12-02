"use strict";
const assert=require("node:assert/strict"),{inspect,emit}=require("../local-thumb-dispatch");
const rom=Buffer.alloc(0x1000),base=0x08000000,plans=[];
for(const [p,n,slot,br,ix,dst,src,inverse] of [
    [0x200,8,0,0,1,1,2,false],[0x420,5,9,3,4,3,4,true]]){
    const h=(a,x)=>rom.writeUInt16LE(x,a),w=(a,x)=>rom.writeUInt32LE(x,a);
    const pool=p+0x20,table=p+0x600,pub=p-0x30;
    h(pub,0x4d00|((pool-((pub+4)&~3))/4));
    h(pub+2,0x9500|slot);w(pool,base+table);
    h(p-8,0x2800|(src<<8)|(n-1));h(p-6,0xd80f);
    h(p-(inverse?2:4),0x9800|(br<<8)|slot);
    h(p-(inverse?4:2),0x0080|(src<<3)|ix);
    h(p,0x5800|(ix<<6)|(br<<3)|dst);h(p+2,0x4687|(dst<<3));
    for(let i=0;i<n;i++){
        w(table+4*i,base+p+0x40+2*i);h(p+0x40+2*i,0x2000+i);
    }
    const plan=inspect(rom,p);
    assert(plan);assert.equal(plan.targets.length,n);
    assert.equal(plan.indexReg,ix);assert.equal(plan.rd,dst);assert.equal(plan.baseReg,br);
    assert(plan.targets.every(x=>!(x&1)));
    plans.push(plan);
    for(const [off,value] of [[p-6,0xdc0f],[p+2,0x4700|dst<<3],[pub+2,0x9500|slot^1]]){
        const copy=Buffer.from(rom);copy.writeUInt16LE(value,off);
        assert.equal(inspect(copy,p),null);
    }
    const odd=Buffer.from(rom);odd.writeUInt32LE(base+p+0x41,table);assert.equal(inspect(odd,p),null);
}
if(process.argv[2])emit(process.argv[2],plans);
console.log("PASS stack-published Thumb tables with 8/5 cases, both load orders, distinct destination and negative bounds/mode");

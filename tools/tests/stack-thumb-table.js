"use strict";
const assert=require("node:assert/strict"),{inspect,emit}=require("../local-thumb-dispatch");
const rom=Buffer.alloc(0x1400),base=0x08000000,plans=[];
for(const [p,n,slot,br,ix,dst,src,inverse,dist=0x30] of [
    [0x200,8,0,0,1,1,2,false],[0x420,5,9,3,4,3,4,true],[0xa0c,13,6,2,5,2,5,true,0x12c]]){
    const h=(a,x)=>rom.writeUInt16LE(x,a),w=(a,x)=>rom.writeUInt32LE(x,a);
    const pool=p+0x20,table=p+(dist===0x30?0x600:0x500),pub=p-dist;
    h(pub,0x4d00|((pool-((pub+4)&~3))/4));
    h(pub+2,0x9500|slot);w(pool,base+table);
    h(p-8,0x2800|(src<<8)|(n-1));h(p-6,dist===0x30?0xd80f:0xd8e4);
    h(p-(inverse?2:4),0x9800|(br<<8)|slot);
    h(p-(inverse?4:2),0x0080|(src<<3)|ix);
    h(p,0x5800|(ix<<6)|(br<<3)|dst);h(p+2,0x4687|(dst<<3));
    for(let i=0;i<n;i++){
        const target=i===0&&dist!==0x30?p-58:p+0x40+2*i;
        w(table+4*i,base+target);h(target,0x2000+i);
    }
    const plan=inspect(rom,p);
    assert(plan);assert.equal(plan.targets.length,n);
    assert.equal(plan.indexReg,ix);assert.equal(plan.rd,dst);assert.equal(plan.baseReg,br);
    assert(plan.targets.every(x=>!(x&1)));assert.equal(plan.originalReadOnMiss,true);
    plans.push(plan);
    for(const [off,value] of [[p-6,0xdc0f],[p+2,0x4700|dst<<3],[pub+2,0x9500|slot^1]]){
        const copy=Buffer.from(rom);copy.writeUInt16LE(value,off);
        assert.equal(inspect(copy,p),null);
    }
    const odd=Buffer.from(rom);odd.writeUInt32LE(base+p+0x41,table);assert.equal(inspect(odd,p),null);
}
if(process.argv[2])emit(process.argv[2],plans);
console.log("PASS stack-published Thumb tables with 8/5/13 cases, both load orders, distinct destination and negative bounds/mode");

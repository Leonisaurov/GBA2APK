"use strict";
// Pressure-test the proof obligations on original synthetic data; does not
// decode a CFG, install a resource, or alter the recompiler.
const assert=require("node:assert/strict");
const ROM=0x08000000, table=0x180, consumer=0x08000108;
const shape=[{site:consumer,offset:0,kind:"ldrsh"},{site:consumer+2,offset:2,kind:"ldrsh"},
             {site:consumer+4,offset:2,kind:"ldrh"}];
const taken=[{selector:2,slot:0},{selector:7,slot:3},{selector:31,slot:6}];
const base=Buffer.alloc(0x200,0xcc);
for(const [slot,x,y] of [[0,-7,18],[3,320,-32768],[6,-1,-2]]){
    base.writeInt16LE(x,table+4*slot);base.writeInt16LE(y,table+4*slot+2);
}
const unowned=[[0x104,0x120],[0x160,0x164]];
function receipt(image,paths,complete=true,blocked=unowned,writable=[]){
    if(!complete||!paths.length)return null;
    const rows=new Map();
    for(const p of paths){
        if(p.fallback)continue;
        if(!Number.isInteger(p.selector)||!Number.isInteger(p.slot)||p.slot<0||
            p.selector<0||p.selector>255||!Number.isSafeInteger(4*p.slot))return null;
        const at=table+4*p.slot;
        if(at+4>image.length||[...blocked,...writable].some(([a,b])=>at<b&&at+4>a))return null;
        const candidate={row:ROM+at,values:[image.readInt16LE(at),image.readInt16LE(at+2),image.readUInt16LE(at+2)]};
        if(rows.has(p.selector)&&rows.get(p.selector).row!==candidate.row)return null;
        rows.set(p.selector,candidate);
    }
    return rows.size?rows:null;
}
function project(plan,detached,site,selector,rowAddress,offset,kind){
    const lane=shape.findIndex(o=>o.site===site&&o.offset===offset&&o.kind===kind);
    const row=plan?.get(selector);
    if(!detached||!row||lane<0||rowAddress!==row.row||(rowAddress&3)!==0)return null;
    return row.values[lane];
}
const known=receipt(base,[...taken,{selector:9,fallback:true}]);
assert.deepEqual([...known.keys()],[2,7,31]);
assert.deepEqual([...known.values()].map(r=>r.values),[[-7,18,18],[320,-32768,32768],[-1,-2,65534]]);
let yes=0,no=0;
for(const [selector,{row,values}] of known){
    shape.forEach(({site,offset,kind},lane)=>{
        assert.equal(project(known,true,site,selector,row,offset,kind),values[lane]);yes++;
        for(const a of [row-4,row+1,row+2,row+4,0x02001800]){
            assert.equal(project(known,true,site,selector,a,offset,kind),null);no++;
        }
        assert.equal(project(known,true,site,selector,row,offset^2,kind),null);no++;
        assert.equal(project(known,false,site,selector,row,offset,kind),null);no++;
    });
}
assert.equal(project(known,true,consumer,9,ROM+table+4*2,0,"ldrsh"),null);no++;
// Not an interval: bytes in skipped rows neither grant access nor determine the receipt.
const mutated=Buffer.from(base);mutated.fill(0,table+4,table+12);
assert.deepEqual(receipt(mutated,taken),receipt(base,taken));no++;
assert.equal(receipt(base,taken,false),null);no++;
assert.equal(receipt(base,[...taken,{selector:9,slot:null}]),null);no++;
assert.equal(receipt(base,[...taken,{selector:7,slot:5}]),null);no++;
assert.equal(receipt(base,taken,true,[...unowned,[table+13,table+14]]),null);no++;
assert.equal(receipt(base,taken,true,unowned,[[table+24,table+28]]),null);no++;
assert.equal(receipt(base,taken.slice(0,2).concat({selector:31,slot:4096})),null);no++;
console.log(`PASS nonperiodic s16 receipt model: ${yes} exact lanes, ${no} exclusion/mutation controls`);

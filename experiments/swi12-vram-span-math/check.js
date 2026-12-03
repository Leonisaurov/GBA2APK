"use strict";
const assert = require("node:assert/strict");
const BASE=0x06000000, LIMIT=0x07000000, PERIOD=0x20000, CUT=0x18000;

// Shared contract accepts logical start and exclusive-end. Validate the whole
// logical end, not just the rounded-down written span: R1 returns the former.
function checkSpan(start,end){
    if(!Number.isInteger(start)||!Number.isInteger(end)||
       start<BASE||start>=LIMIT||end>LIMIT||end<=start||(start&1)!==0)return false;
    const off=start&(PERIOD-1);
    const remaining=(off<CUT?CUT:PERIOD)-off;
    const len=end-start; // subtraction safe because both absolute operands are in bounds
    return len>=2&&len<=remaining;
}
// Safe interface when the compiler has a decoded length: prove it can be
// added BEFORE producing exclusive end. Java can write the identical guards.
function checkedEnd(start,size){
    if(!Number.isInteger(start)||!Number.isInteger(size)||
       start<BASE||start>=LIMIT||size<2||size>LIMIT-start)return null;
    const end=start+size;
    return checkSpan(start,end)?end:null;
}

// Independent mapping by modulus and subtraction. Given a halfword-aligned
// start, verify the logical successor of each byte is physically contiguous.
const physical=a=>{
    const off=(a-BASE)%PERIOD;
    return off>=CUT?off-0x8000:off;
};
function brute(start,end){
    if(!Number.isInteger(start)||!Number.isInteger(end)||start%2!==0||
       start<BASE||start>=LIMIT||end>LIMIT||end-start<2)return false;
    let prior=physical(start);
    for(let a=start+1;a<end;++a){
        const next=physical(a);
        if(next!==prior+1)return false;
        prior=next;
    }
    return true;
}

const cases=[
    [0x05fffffe,0x06000000,false],
    [0x06000000,0x06000002,true],
    [0x06000001,0x06000003,false],
    [0x06000000,0x06000001,false],
    [0x06017ffc,0x06017fff,true], // odd logical length; stores one halfword
    [0x06017ffe,0x06018000,true],
    [0x06017ffe,0x06018001,false], // would only write same pair; cursor outside
    [0x06017ffe,0x06018002,false], // would write across first physical jump
    [0x06018000,0x06018002,true],
    [0x0603fffe,0x06040000,true],
    [0x0603fffe,0x06040001,false],
    [0x0603fffe,0x06040002,false],
    [0x06fffffc,0x06ffffff,true], // writes only fffc..fffd
    [0x06fffffe,0x07000000,true], // writes fffe..ffff, not the exclusive end
    [0x06fffffe,0x07000001,false], // cursor crosses into OAM
    [0x06fffffe,0x07000002,false], // would write OAM
    [0x06ffffff,0x07000000,false],
    [0x07000000,0x07000002,false],
    [0x06fffffe,0x80000000,false],
    [0x06fffffe,-0x7fffffff,false],
    [0x06000000,0x106000002,false],
    [NaN,0x06000002,false],
    [0x06000000,Infinity,false],
    [0x06000000,(0x06000002+0.5),false],
];
for(const [start,end,expected] of cases){
    assert.equal(checkSpan(start,end),expected,[start,end]);
    assert.equal(brute(start,end),expected,[start,end]);
    assert.equal(checkedEnd(start,end-start),expected?end:null,[start,end]);
}
for(const bad of [0x7fffffff,0x80000000,0xffffffff,Number.MAX_SAFE_INTEGER,-0x80000000,2.5,NaN,Infinity]){
    assert.equal(checkedEnd(0x06fffffe,bad),null,bad);
}
let tested=0;
// No need to repeat identical interior arithmetic in all 128 periods:
// cover both seams plus a deterministic spread of offsets and lengths across
// all periods. For each compare with every-byte physical reference.
for(let page=BASE;page<LIMIT;page+=PERIOD){
    for(const off of [0,2,0x460,0x17ffa,0x17ffc,0x17ffe,0x18000,0x18002,0x1fffa,0x1fffc,0x1fffe]){
        for(const n of [0,1,2,3,4,5,6,7,8,9,17,64,129,4097]){
            const start=page+off,end=start+n;
            assert.equal(checkSpan(start,end),brute(start,end),[start,end]);
            assert.equal(checkedEnd(start,n),checkSpan(start,end)?end:null,[start,n]);
            tested++;
        }
    }
}
console.log(`PASS ${cases.length} explicit edges, 8 malformed lengths and ${tested} independent bus ranges`);

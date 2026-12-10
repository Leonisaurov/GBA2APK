"use strict";

// Offline evidence model only. Expected descriptor/pipe evidence in this
// fixture is locally authored; do not use it as a user-ROM metadata API.
module.exports=function compare({expected,before,after,walk,sentinel}){
    const byRow=list=>{
        const map=new Map();
        for(const r of list){
            if(map.has(r.tableRow))throw Error("duplicate-descriptor");
            map.set(r.tableRow,r);
        }
        return map;
    };
    const from=byRow(before),to=byRow(after),canonical=byRow(expected);
    if(!expected.length||[...from.keys(),...to.keys()].some(k=>!canonical.has(k)))
        throw Error("unknown-descriptor");
    const shape=["tableRow","source","destination","bytes","control","role"];
    function lanes(row,old){
        if(!old)return new Map();
        if(shape.some(k=>old[k]!==row[k]))throw Error("descriptor-identity-changed");
        const lanes=new Map();
        for(const w of old.owners){
            const off=w.offset,n=w.bytes;
            if(w.owner!==row.tableRow||w.role!==row.role||w.ownerType!=="source-field")
                throw Error("foreign-effect-owner");
            if(!Number.isSafeInteger(off)||!Number.isSafeInteger(n)||off<0||n<1||off+n>row.bytes||
                w.source!==row.source+off||w.destination!==row.destination+off)
                throw Error("typed-range-spill-or-drift");
            for(let i=off;i<off+n;i++)lanes.set(i,w.owner);
        }
        return lanes;
    }
    if(expected.some((r,i)=>r.role!=="copy"||!Number.isSafeInteger(r.bytes)||r.bytes<4||r.bytes>0x8000||
       ((r.source|r.destination|r.bytes)&3)||
       ((r.control&0xffe00000)>>>0)!==0x84000000||(r.control&0x1fffff)*4!==r.bytes||
       i&&r.tableRow!==expected[i-1].tableRow+12||expected.slice(0,i).some(s=>
           s.destination<r.destination+r.bytes&&r.destination<s.destination+s.bytes)))
        throw Error("unsupported-descriptor-sequence");
    const rows=expected.map(row=>{
        const before=lanes(row,from.get(row.tableRow)),after=lanes(row,to.get(row.tableRow));
        if([...before.keys()].some(k=>!after.has(k)))throw Error("nonmonotonic-ownership");
        const gaps=[];
        for(let i=0;i<row.bytes;i++){
            if(after.has(i))continue;
            const last=gaps.at(-1);
            if(last&&last.offset+last.bytes===i)last.bytes++;
            else gaps.push({offset:i,bytes:1});
        }
        return {tableRow:row.tableRow,before:before.size,after:after.size,gaps,
            effectsComplete:to.has(row.tableRow)&&gaps.length===0};
    });
    const sentinelPresent=sentinel?.at===expected.at(-1).tableRow+12&&
        Array.isArray(sentinel.words)&&sentinel.words.length===3&&sentinel.words.every(x=>x===0);
    const walkProven=walk?.rootCertified===true&&walk?.ordering==="ordinary-word-copy-before-next"&&
        walk?.endedAt===sentinel?.at&&Array.isArray(walk?.rows)&&walk.rows.length===expected.length&&
        expected.every((r,i)=>r.tableRow===walk.rows[i]);
    const descriptorsClosed=rows.every(r=>r.effectsComplete);
    const terminalClosed=descriptorsClosed&&sentinelPresent&&walkProven;
    return {rows,descriptorsClosed,sentinelPresent,walkProven,terminalClosed,
        // A further normal AOT scheduling proof would still be needed.
        eligibleForIndependentExitProof:terminalClosed};
};

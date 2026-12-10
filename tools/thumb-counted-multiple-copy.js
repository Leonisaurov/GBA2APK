"use strict";
// Diagnostic only: a closed Thumb-1 startup loop whose source is independently
// classified as initialized data. Does not mint ownership or admit execution.
const ROM = 0x08000000;
const overlap = (a,b,c,d) => a < d && c < b;
function inspect(rom, {entry, predecessor, incoming, owns} = {}) {
    if (!Buffer.isBuffer(rom) || !(incoming instanceof Map) || typeof owns !== "function")
        return null;
    const fit = (p,n) => Number.isSafeInteger(p) && p >= ROM+0xc0 &&
        p <= ROM + Math.min(rom.length,0x02000000)-n;
    if (!fit(entry,16) || entry%2 || !fit(predecessor,2) || predecessor%2 ||
        overlap(predecessor,predecessor+2,entry,entry+16)) return null;
    const h = p => rom.readUInt16LE(p-ROM);
    const w = p => rom.readUInt32LE(p-ROM);
    const loop = entry+6;
    // Require independent exact rooted predecessor sets. Unknown indirect
    // predecessors must not be serialized as a closed set by the caller.
    for (let p=entry;p<=entry+14;p+=2) {
        const proof = incoming.get(p);
        const expected = p===entry ? [predecessor] : p===loop ? [p-2,p+6] : [p-2];
        if (!proof || proof.complete!==true || !(proof.from instanceof Set) ||
            proof.from.size!==expected.length || !expected.every(x=>proof.from.has(x))) return null;
    }
    const pools = [];
    const regs = [];
    const values = [];
    for (let p=entry;p<loop;p+=2) {
        const op=h(p), reg=(op>>>8)&7;
        if ((op&0xf800)===0x4800) {
            const pool=((p+4)&~3)+4*(op&255);
            if (!fit(pool,4) || overlap(pool,pool+4,entry,entry+16) ||
                overlap(pool,pool+4,predecessor,predecessor+2) || pools.includes(pool)) return null;
            pools.push(pool); values.push(w(pool));
        } else if ((op&0xf800)===0x2000) {
            values.push(op&255);
        } else return null;
        regs.push(reg);
    }
    const ld=h(loop), st=h(loop+2), sub=h(loop+4), back=h(loop+6);
    if ((ld&0xf800)!==0xc800 || (st&0xf800)!==0xc000 || (sub&0xf800)!==0x3800 ||
        back!==0xd1fb || new Set(regs).size!==3) return null;
    const src=(ld>>>8)&7, dst=(st>>>8)&7, count=(sub>>>8)&7;
    const mask=ld&255, lanes=Array.from({length:8},(_,i)=>i).filter(i=>mask&(1<<i));
    const bytes=4*lanes.length;
    if (!mask || mask!==(st&255) || ![src,dst,count].every(r=>regs.includes(r)&&!(mask&(1<<r))) ||
        new Set([src,dst,count]).size!==3 || (sub&255)!==bytes) return null;
    const [a,b,n]=[src,dst,count].map(r=>values[regs.indexOf(r)]);
    if (!n || n>0x8000 || n%bytes || a%4 || b%4 || !fit(a,n) ||
        ![[0x02000000,0x02040000],[0x03000000,0x03007ffc]].some(([lo,hi])=>b>=lo&&b<=hi-n) ||
        [[entry,16],[predecessor,2],...pools.map(p=>[p,4])].some(([p,len])=>overlap(a,a+n,p,p+len)) ||
        owns({start:a,end:a+n,kind:"initialized-data"})!==true) return null;
    return Object.freeze({entry,load:loop,store:loop+2,exit:loop+8,
        source:a,destination:b,bytes:n,iterations:n/bytes,bytesPerIteration:bytes,
        lanes:Object.freeze(lanes),registers:Object.freeze({src,dst,count})});
}
module.exports={inspect};

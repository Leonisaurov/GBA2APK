"use strict";

// ARMv4T diagnostic only. A claim must classify the entire immutable interval
// independently of the literal pool and loop. No emitted Java or RAM admission.
const ROM = 0x08000000, GPIO = ROM+0xc4;
const overlap = (a,n,b,m) => a < b+m && b < a+n;
const rotate = (n,s) => ((n >>> s) | (n << ((32-s)&31))) >>> 0;

function inspect(rom, {entry, predecessor, incoming, owns} = {}) {
    if (!Buffer.isBuffer(rom) || !(incoming instanceof Map) || typeof owns !== "function")
        return null;
    const end = ROM + Math.min(rom.length,0x02000000);
    const fit = (p,n) => Number.isSafeInteger(p) && p >= ROM+0xc0 && p <= end-n;
    if (!fit(entry,28) || entry%4 || !fit(predecessor,4) || predecessor%4 ||
        overlap(entry,28,predecessor,4)) return null;
    // Cartridge GPIO is memory-mapped even inside the otherwise canonical ROM.
    const plain = (p,n) => fit(p,n) && !overlap(p,n,GPIO,6);
    const w = p => rom.readUInt32LE(p-ROM);
    const loop=entry+12, back=entry+24;
    for(let p=entry;p<=back;p+=4) {
        const proof=incoming.get(p), expected=p===entry?[predecessor]:p===loop?[p-4,back]:[p-4];
        // Must come from a complete independent ARM predecessor proof, never
        // from speculative decoded starts or the pattern being matched.
        if(!proof || proof.complete!==true || !(proof.from instanceof Set) ||
            proof.from.size!==expected.length || !expected.every(e=>proof.from.has(e))) return null;
    }
    const pool=[], initial=new Map();
    for(let p=entry;p<loop;p+=4) {
        const op=w(p), r=(op>>>12)&15;
        if (op>>>28!==14 || r>12 || initial.has(r)) return null;
        if ((op&0x0fff0000)===0x03a00000) {
            initial.set(r,rotate(op&255,2*((op>>>8)&15)));
        } else if ((op&0x0f7f0000)===0x051f0000) {
            const slot=p+8+((op&0x00800000)?1:-1)*(op&0xfff);
            if (!plain(slot,4) || slot%4 || overlap(slot,4,entry,28) ||
                overlap(slot,4,predecessor,4) || pool.includes(slot)) return null;
            pool.push(slot); initial.set(r,w(slot));
        } else return null;
    }
    const ld=w(loop),st=w(loop+4),sub=w(loop+8),branch=w(back);
    if ([ld,st,sub].some(op=>op>>>28!==14) || (branch>>>24)!==0x1a ||
        back+8+((branch<<8)>>6)!==loop || (sub&0x0ff00000)!==0x02500000) return null;
    const src=(ld>>>16)&15,dst=(st>>>16)&15,count=(sub>>>16)&15;
    if (((sub>>>12)&15)!==count || new Set([src,dst,count]).size!==3 ||
        ![src,dst,count].every(r=>initial.has(r))) return null;
    let stride,align,lanes,kind;
    // P=0 U=1 W=0 immediate, with implicit base writeback via post-index.
    if ((ld&0x0fb00000)===0x04900000 && (st&0x0fb00000)===0x04800000 &&
        (ld&0x00400000)===(st&0x00400000)) {
        stride=align=(ld&0x00400000)?1:4;
        const r=(ld>>>12)&15;
        if ((ld&0xfff)!==stride || (st&0xfff)!==stride || r!==((st>>>12)&15) || r>12)
            return null;
        lanes=[r];kind="scalar-post-index";
    // Increment after, no user-register bank transfer, exact list, writeback.
    } else if ((ld&0x0ff00000)===0x08b00000 && (st&0x0ff00000)===0x08a00000) {
        const mask=ld&0xffff;
        if(!mask || mask!==(st&0xffff) || (mask&0xe000)) return null;
        lanes=Array.from({length:13},(_,r)=>r).filter(r=>mask&(1<<r));
        align=4;stride=4*lanes.length;kind="multiple-increment-after";
    } else return null;
    if (lanes.some(r=>[src,dst,count].includes(r)) ||
        rotate(sub&255,2*((sub>>>8)&15))!==stride) return null;
    const a=initial.get(src),b=initial.get(dst),n=initial.get(count);
    if(!n || n>0x8000 || n%stride || a%align || b%align || !plain(a,n) ||
        ![[0x02000000,0x02040000],[0x03000000,0x03007ffc]].some(([lo,hi])=>b>=lo&&b<=hi-n) ||
        [[entry,28],[predecessor,4],...pool.map(p=>[p,4])].some(([p,size])=>overlap(a,n,p,size)) ||
        owns({start:a,end:a+n,kind:"initialized-data"})!==true) return null;
    return Object.freeze({kind,entry,load:loop,store:loop+4,exit:back+4,
        source:a,destination:b,bytes:n,iterations:n/stride,bytesPerIteration:stride,
        lanes:Object.freeze(lanes),registers:Object.freeze({src,dst,count})});
}
module.exports={inspect};

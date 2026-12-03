"use strict";
const assert = require("node:assert/strict");
// Semantic trace contract with real address/width metadata. Not a guest
// decoder: records are the future extractor's expected observable input.
function witness(kind, base, samples) {
    const trace = [];
    let last = 0, count = 2, repeated = 0;
    // Noncanonical values are intentional. Proof uses relations, not 60/30.
    const delay = 2, rate = 3, mask = 0x003;
    for (const raw of samples) {
        const held = ~raw & 0x3ff, changed = held !== last;
        const pressed = held & ~last, released = last & ~held;
        repeated = kind === "libgba" ? (repeated | pressed) & ~released : held;
        const reg = { raw, held, last, reads: [], writes: [], repeat: false };
        const rd = (offset,width,value) => (reg.reads.push({address:base+offset,width}), value);
        const wr = (offset,width) => reg.writes.push({address:base+offset,width});
        if (kind === "libgba") {
            if (changed) count = rd(0,1,delay);
            if (rd(0,1,delay) && --count === 0) {
                count = rd(1,1,rate);
                repeated |= held;
                reg.repeat = true;
            }
            wr(2,1);
        } else if (rd(5,1,delay)) {
            const eligible = held & rd(2,2,mask);
            if (!eligible || changed) {
                count = rd(5,1,delay);
            } else {
                count--;
                repeated &= ~eligible; // suppress unchanged eligible holds
                if (count === 0) {
                    count = rd(6,1,rate);
                    repeated |= eligible;
                    reg.repeat = true;
                }
            }
            wr(4,1);
        }
        reg.counter = count;
        reg.output = repeated;
        trace.push(reg);
        last = held;
    }
    return trace;
}
const absolute = (events,width) => [...new Set(events.filter(e=>e.width===width).map(e=>e.address))].sort((a,b)=>a-b);
function classify(base, trace) {
    if ((base&1) || trace.length<5 || !trace.every((s,i)=>s.held===(~s.raw&0x3ff) &&
        s.last===(i?trace[i-1].held:0))) return null;
    const reads=trace.flatMap(s=>s.reads), writes=trace.flatMap(s=>s.writes);
    const same=(actual,...expected)=>String(actual)===String(expected);
    const reloads=trace.filter(s=>s.repeat);
    if (!reloads.length || !trace.some(s=>s.held && s.held!==s.last)) return null;
    if (same(absolute(reads,1),base,base+1) && !absolute(reads,2).length &&
        same(absolute(writes,1),base+2) &&
        reloads.every(s=>(s.output&s.held)===s.held && s.reads.some(e=>e.address===base+1)) &&
        trace.every((s,i)=>!i || s.repeat || s.output===((trace[i-1].output|(s.held&~s.last))&~(s.last&~s.held))))
        return "libgba-shaped";
    if (!(base&3) && same(absolute(reads,1),base+5,base+6) &&
        same(absolute(reads,2),base+2) && same(absolute(writes,1),base+4) &&
        reloads.every(s=>s.reads.some(e=>e.address===base+6)) &&
        trace.some(s=>s.held && s.held===s.last && !s.repeat && s.output!==s.held))
        return "tonc-shaped";
    return null;
}
const states = [0,3,3,3,3,3,1,1,1,0];
const samples = states.map((h,i)=>(~h&0x3ff)|((i%2?63:7)<<10));
for (const row of [0x03002000,0x03004600]) {
    const lib= witness("libgba",row+2,samples), tonc=witness("tonc",row,samples);
    assert.equal(classify(row+2,lib),"libgba-shaped");
    assert.equal(classify(row,tonc),"tonc-shaped");
    assert.equal(classify(row,lib),null); // incorrect alignDown loses true owner
    assert.equal(classify(row+2,tonc),null);
    assert.equal(classify(row+2,witness("tonc",row+2,samples)),null);
    const badInput=structuredClone(lib);
    badInput[1].raw^=1;
    assert.equal(classify(row+2,badInput),null);
    const badReload=structuredClone(lib);
    for (const s of badReload) for (const e of s.reads) if(e.address===row+3)e.address=row+2;
    assert.equal(classify(row+2,badReload),null);
    assert.notDeepEqual(lib.map(s=>s.output),tonc.map(s=>s.output));
}
// libgba fit permits aligned placement when its actual field ownership agrees:
assert.equal(classify(0x03002000,witness("libgba",0x03002000,samples)),"libgba-shaped");
console.log("PASS two relocations, 10 negative controls, noncanonical delay/rate, active-low upper-bit noise");

"use strict";
const a=require("node:assert/strict"),fs=require("node:fs"),crypto=require("node:crypto");
const [input,probe]=process.argv.slice(2),rom=fs.readFileSync(input),
    x=JSON.parse(fs.readFileSync(probe,"utf8")),base=0x08000000;
a.equal(crypto.createHash("sha256").update(rom).digest("hex"),
    "4691845d1b45608f162479b5e7d1eed56088dc7720d2591d74b274d5c103f83b");
const h=at=>rom.readUInt16LE(at-base),w=at=>rom.readUInt32LE(at-base),
    hex=n=>"0x"+n.toString(16);
function bl(at){
    const hi=h(at),lo=h(at+2);
    a.equal(hi&0xf800,0xf000);a.equal(lo&0xf800,0xf800);
    return ((at+4+((hi<<21)>>9)+((lo&0x7ff)<<1))|1)>>>0;
}
function hip(at) {return (h(at)&0xf800)===0xf000;}
function branch(from,at) {
    if(!(from&1)){
        const op=w(at);
        a.equal(op&0x0e000000,0x0a000000);
        return at+8+((op<<8)>>6);
    }
    if(hip(at))return bl(at);
    const op=h(at);
    if((op&0xf800)===0xe000)return (at+4+((op<<21)>>20))|1;
    a.equal(op&0xf000,0xd000);
    return (at+4+((op<<24)>>23))|1;
}
a.equal(x.attempts,0);a.equal(x.targetVisited,false);a.equal(x.targetDiscarded,false);
a.equal(x.usedBlocks,12000);
const path=x.entryRouteWithHints;
a.equal(path.length,11);a.equal(path[0].from,x.entryTarget);a.equal(path.at(-1).to,x.source);
let continuations=0;
for(const [i,e] of path.entries()){
    if(i)a.equal(path[i-1].to,e.from);
    if(e.receipt==="encoded-target"){
        a.equal(branch(e.from,e.site),e.to);
    }else if(e.receipt==="pc-derived"){
        a.equal(w(e.site-4),0xe59fc000); // LDR IP,[PC,#0]
        a.equal(w(e.site),0xe12fff1c);   // BX IP
        a.equal(w(e.site+4),e.to);
    }else if(e.receipt==="unattributed-successor"){
        a.equal(e.from&1,1);a.equal(e.to&1,1);
        const call=(e.to&~1)-4;
        a.ok(call>=(e.from&~1));
        const callee=bl(call);
        e.assessment="encoded return site (conditional on call returning)";
        e.call=hex(call);e.callee=hex(callee);continuations++;
    }else a.equal(e.receipt,"emitted-continuation");
}
a.equal(continuations,4);
a.equal(x.pending.length,1);
const p=x.pending[0];
a.equal(p.from,x.source);a.equal(bl(p.site),p.target);
a.equal(p.target,0x08023a71);a.equal(p.phase,"entry-and-proven-roots");
console.log(JSON.stringify({verdict:"known encoded successor queued, not attempted when phase A exhausted",
    used:x.usedBlocks,witness:p,conditionalCallContinuations:continuations,prefix:x.prefix.map(hex)},null,2));

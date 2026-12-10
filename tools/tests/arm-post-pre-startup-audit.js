"use strict";
const assert=require("node:assert/strict");
const {armPostPreWordCopies}=require("../translation-audit");
const root=0x08000000;
for(const shift of [0,0x40]){
    const b=Buffer.alloc(0x650),call=0x10c+shift,helper=0x200+shift,pool=0x160+shift,
        src=0x400+shift,dst=0x03000100,w=(at,v)=>b.writeUInt32LE(v>>>0,at);
    for(let r=0;r<3;r++){const at=call-12+4*r;w(at,0xe59f0000|(r<<12)|(pool+4*r-at-8));}
    w(call,0xeb000000|((helper-call-8)>>2));
    [root+src,dst,12].forEach((v,i)=>w(pool+4*i,v));
    [0xe3c22003,0xe2411004,0xe0802002,0xe1500002,0x012fff1e,0xe4903004,0xe5a13004,0xeafffffa]
        .forEach((v,i)=>w(helper+4*i,v));
    const from=root+call-12,edge={addr:root+helper,thumb:false,auditDirect:{from,site:root+call},
        auditRoute:{kind:"encoded-target"}};
    const block={key:from,lines:[12,8,4,0].map(n=>"/* 0x"+(root+call-n).toString(16)+": arm */"),
        succs:[edge]};
    const read=x=>armPostPreWordCopies(x,[block]).rows;
    assert.deepEqual(read(b),[{callSite:root+call,helper:root+helper,readSite:root+helper+20,
        source:root+src,destination:dst,bytes:12,ownership:"unproved",form:"arm-post-load-pre-store"}]);
    for(const [at,value] of [[pool+4,dst+0x8000],[pool+4,0x03007ffc],[pool+8,7],[pool,root+call],
        [pool,root+pool],[pool,root+src+1],[call,0xea000000|((helper-call-8)>>2)],
        [helper+24,0xe4813004],[helper+28,0xeafffff9]]){
        const copy=Buffer.from(b);copy.writeUInt32LE(value>>>0,at);assert.deepEqual(read(copy),[]);
    }
    assert.deepEqual(armPostPreWordCopies(b,[{...block,lines:block.lines.slice(1)}]).rows,[]);
    assert.deepEqual(armPostPreWordCopies(b,[{...block,succs:[{...edge,thumb:true}]}]).rows,[]);
    w(pool+8,0);assert.equal(read(b)[0].bytes,0,"an aligned no-op has neither data nor executable authority");
}
console.log("PASS exact ARM post-read pre-write startup candidates, initialization ownership unproved");

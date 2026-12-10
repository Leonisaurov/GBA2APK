"use strict";
const fs=require("node:fs"),dir=process.argv[2],base=0x08000000,rom=Buffer.alloc(0x2200);
rom.writeUInt32LE(0xea00007e,0);rom[0xb2]=0x96;rom.writeUInt32LE(0xeafffffe,0x200);
let at=0x400;
const seeds=[],rows=[];
const pairs=[[0,0],[1,1],[1,2],[0,0xffffffff],[1,0xffffffff],[0xffffffff,0xffffffff],
    [0x80000000,0xffffffff],[0x80000000,1],[0x7fffffff,2],[0x10000,0x10000],
    [0x80000000,0x80000000],[0x12345678,0xabcd5678],[0xabcdef01,0x1357]];
const accumulators=[[0,0],[0xffffffff,0xffffffff],[0x80000000,0x80000000],[0xffffffff,0x0fffffff]];
function record(word,thumb,cond,kind,s){
    const key=base+at+Number(thumb);
    if(thumb){rom.writeUInt16LE(word,at);rom.writeUInt16LE(0xe7fe,at+2);}
    else{rom.writeUInt32LE(word>>>0,at);rom.writeUInt32LE(0xeafffffe,at+4);}
    at+=8;seeds.push("0x"+key.toString(16));
    for(const [a,b] of pairs)for(const [lo,hi] of accumulators)for(let flags=0;flags<16;flags++){
        const x=(flags*0x10000000+0x1f+Number(thumb)*32)>>>0;
        rows.push([key.toString(16),cond,kind,s,a.toString(16),b.toString(16),
            lo.toString(16),hi.toString(16),x.toString(16)].join(" "));
    }
}
for(let cond=0;cond<15;cond++)for(const s of [0,1]){
    for(const a of [0,1])
        record((cond<<28)|(a<<21)|(s<<20)|(2<<16)|((a?4:0)<<12)|(1<<8)|0x90,
            false,cond,a?"mla":"mul",s);
    for(const [u,a,kind] of [[0,0,"umull"],[0,1,"umlal"],[1,0,"smull"],[1,1,"smlal"]])
        record((cond<<28)|0x00800000|(u<<22)|(a<<21)|(s<<20)|(3<<16)|(2<<12)|(1<<8)|0x90,
            false,cond,kind,s);
}
record(0x4348,true,14,"thumb",1);
fs.writeFileSync(dir+"/multiply.gba",rom);
fs.writeFileSync(dir+"/multiply.json",JSON.stringify({seeds,relocations:[]}));
fs.writeFileSync(dir+"/vectors",rows.join("\n")+"\n");

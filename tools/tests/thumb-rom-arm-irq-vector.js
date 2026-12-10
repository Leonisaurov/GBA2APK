"use strict";
const assert=require("node:assert/strict");
const {discover}=require("../thumb-rom-arm-irq-vector");
const B=0x08000000;
function fixture(shift,tag,roles){
    const image=Buffer.alloc(0x400), entry=B+0xc0,start=B+0x140+shift,publish=B+0x100,
        pointer=publish+20,vector=publish+24,ack=start+56;
    const write=(site,v)=>image.writeUInt32LE(v>>>0,site-B);
    const half=(site,v)=>image.writeUInt16LE(v,site-B);
    const line=a=>"  /* 0x"+a.toString(16)+": synthetic */";
    const full=(key,sites,succs=[])=>({key,lines:sites.map(line),succs});
    const edge={addr:publish,thumb:true};
    // ARM LDR r7,[pc,#8]; BX r7 (independently checked boot interwork).
    write(entry,0xe59f7008);write(entry+4,0xe12fff17);write(entry+16,publish|1);
    half(publish,0x4800|3<<8|5);
    half(publish+2,0x4800|6<<8|4);
    // R3 = literal vector (slot+24); R6 = literal handler (slot+20).
    half(publish+4,0x6000|3<<3|6);
    half(publish+6,0x4770);
    write(pointer,start|tag);write(vector,0x03007ffc);
    const [io,ptr,mask,old]=roles;
    const lane=(kind,rn,rd,off)=>kind|rn<<16|rd<<12|off;
    const leaf=[0xe3a00301|io<<12,0xe59f0000|ptr<<12|(ack-(start+12)),0xe2800c02|io<<16|io<<12,
        lane(0xe1d000b0,io,mask,2),lane(0xe1c000b0,io,mask,2),lane(0xe1d000b0,ptr,old,0),
        0xe1800000|old<<16|old<<12|mask,lane(0xe1c000b0,ptr,old,0),0xe12fff1e];
    leaf.forEach((op,i)=>write(start+4*i,op));write(ack,0x03007ff8);
    return {image, entry, start, publish, pointer, vector, ack, write, half, full, edge,
        blocks:[full(entry,[entry,entry+4],[edge]),full(publish|1,[publish,publish+2,publish+4,publish+6])]};
}
for(const [shift,tag,roles] of [[0,1,[0,1,2,3]],[0x40,0,[3,2,1,0]]]){
    const f=fixture(shift,tag,roles),p=discover(f.image,f.entry,f.blocks);
    assert.deepEqual(p,{site:f.publish+4,vector:f.vector,literal:f.pointer,raw:f.start|tag,
        start:f.start,end:f.start+36,pool:f.ack});
}
for(const modify of [
    f=>f.write(f.vector,0x03fffffc),   // mirror not proven
    f=>f.write(f.pointer,f.start|2),   // reject raw low bits 10
    f=>f.write(f.pointer,f.start|3),   // reject raw low bits 11
    f=>f.write(f.pointer,0x03000301),  // no executable WRAM inference
    f=>f.half(f.publish+4,0x801e),     // STRH, not STR word
    f=>f.half(f.publish+4,0x605e),     // nonzero displacement
    f=>f.half(f.publish+2,0x2600),     // scratch clobber
    f=>f.write(f.ack,0x03007ffc),      // wrong BIOS flag slot
    f=>f.write(f.start+32,0xe12fff13), // arbitrary exit
    f=>f.write(f.start+24,0xe0233002), // XOR, not accumulated OR
    f=>f.write(f.entry+16,0x08000181), // decoded record without matching ROM edge
    f=>{f.blocks[0].succs=[];},        // guessed isolated block
    f=>{f.blocks[1].lines.splice(1,1);}, // emitted instruction missing
    f=>{f.blocks[1].auditUnsupported=f.publish+4;},
    f=>{                              // competing rooted Thumb ownership within leaf
       f.blocks[0].succs.push({addr:f.start+2,thumb:true,auditDirect:{from:f.entry},auditRoute:{kind:"encoded-target"}});
       f.blocks.push(f.full((f.start+2)|1,[f.start+2]));
    },
    f=>{                              // executing publication word is not a literal pool
       f.blocks[0].succs.push({addr:f.pointer,thumb:false,auditDirect:{from:f.entry},auditRoute:{kind:"encoded-target"}});
       f.blocks.push(f.full(f.pointer,[f.pointer]));
    },
]){
    const f=fixture(0,1,[0,1,2,3]);modify(f);assert.equal(discover(f.image,f.entry,f.blocks),null);
}
const f=fixture(0,1,[0,1,2,3]);
assert.equal(discover(f.image,f.entry,f.blocks,(a,n)=>a===f.start&&n===36),null);
console.log("2 relocated/register-renamed ARM vectors; 17 static refusals");

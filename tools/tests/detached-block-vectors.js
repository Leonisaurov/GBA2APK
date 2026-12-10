"use strict";
const fs=require("node:fs"),dir=process.argv[2],base=0x08000000,rom=Buffer.alloc(0x2200);
rom.writeUInt32LE(0xea00007e,0);rom[0xb2]=0x96;rom.writeUInt32LE(0xeafffffe,0x200);
const all=[],seeds=[];
let at=0x400;
function record(op,thumb,mode,load,wb,rn,mask,empty=false,cond=14){
    const key=(base+at)|Number(thumb);
    if(thumb){rom.writeUInt16LE(op,at);rom.writeUInt16LE(0xe7fe,at+2);}
    else{rom.writeUInt32LE(op>>>0,at);rom.writeUInt32LE(0xeafffffe,at+4);}
    seeds.push("0x"+key.toString(16));at+=8;
    for(const z of (cond===14?[0]:[0,1]))for(let offset=0;offset<4;offset++)
        all.push([key.toString(16),mode,load,wb,rn,mask.toString(16),offset,Number(empty),cond,z].join(" "));
}
for(const [mode,p,u] of [["ia",0,1],["ib",1,1],["da",0,0],["db",1,0]])
    for(const l of [0,1])for(const w of [0,1])for(const mask of [0x91,0x9,0x88,0x8101,0]){
        const op=0xe8000000|(p<<24)|(u<<23)|(w<<21)|(l<<20)|(3<<16)|mask;
        for(const cond of [14,0,1])
            record((op&0x0fffffff)|(cond<<28),false,mode,l,w,3,mask,mask===0,cond);
    }
for(const l of [0,1])for(const mask of [0x91,0x9,0x88,0]){
    const op=0xc300|(l<<11)|mask;
    record(op,true,"ia",l,1,3,mask,mask===0);
}
for(const mask of [1,0x81,0x55])for(const extra of [0,1]){
    record(0xb400|(extra<<8)|mask,true,"db",0,1,13,mask|(extra<<14));
    record(0xbc00|(extra<<8)|mask,true,"ia",1,1,13,mask|(extra<<15));
}
fs.writeFileSync(dir+"/block.gba",rom);
fs.writeFileSync(dir+"/block.json",JSON.stringify({seeds,relocations:[]}));
fs.writeFileSync(dir+"/vectors",all.join("\n")+"\n");

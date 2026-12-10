"use strict";
const fs=require("node:fs"),dir=process.argv[2],b=Buffer.alloc(0x1000),entries=[];
let pc=0x200,body=0x500;
const w=(at,v)=>b.writeUInt32LE(v>>>0,at);
w(0,0xea00007e);b[0xb2]=0x96;
function add(op,info){
    w(pc,0xeb000000|(((body-pc-8)/4)&0xffffff));pc+=4;
    entries.push([(0x08000000+body).toString(16),...info].join(" "));
    w(body,op);w(body+4,0xeafffffe);body+=8;
}
for(const [name,p,u] of [["ia",0,1],["ib",1,1],["da",0,0],["db",1,0]]){
    for(const load of [0,1])for(const mask of [0x2501,0x5804,0x7f81]){
        const op=0xe8400000|(p<<24)|(u<<23)|(load<<20)|(3<<16)|mask;
        add(op,[name,load,mask.toString(16),0]);
    }
    const mask=0xa101;
    add(0xe8500000|(p<<24)|(u<<23)|(3<<16)|mask,[name,1,mask.toString(16),1]);
}
w(pc,0xeafffffe);
fs.writeFileSync(dir+"/bank.gba",b);
fs.writeFileSync(dir+"/vectors",entries.join("\n")+"\n");

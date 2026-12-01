"use strict";
const fs=require("node:fs"),dir=process.argv[2],b=Buffer.alloc(0x2000),entries=[];
let pc=0x200,body=0x700;
const w=(at,v)=>b.writeUInt32LE(v>>>0,at);
w(0,0xea00007e);b[0xb2]=0x96;
function add(name,opcode,cond,fields,value){
    w(pc,0xeb000000|(((body-pc-8)/4)&0xffffff));pc+=4;
    w(body,opcode|(cond<<28));w(body+4,0xeafffffe);
    entries.push([0x08000000+body,name,cond,fields,value>>>0].join(" "));
    body+=8;
}
for(const cond of [0,1,14])for(const saved of [0,1]){
    const s=saved<<22;
    add(saved?"mrs-s":"mrs-c",0x010f5000|s,cond,0,0);
    for(let field=1;field<=15;field++){
        add(saved?"msr-s":"msr-c",0x0120f000|s|field<<16,cond,field,saved?0xb00000f3:0xb00000d2);
        const immediate=field&1?saved?0xf3:0xd2:0x20a;
        const value=field&1?immediate:0xa0000000;
        add(saved?"msr-s":"msr-c",0x0320f000|s|field<<16|immediate,cond,field,value);
    }
}
for(const next of [0x10,0x11,0x12,0x13,0x17,0x1b,0x1f])
    for(const irqFiq of [0,0x40,0x80,0xc0])
        add("msr-c",0x0121f000,14,1,next|irqFiq);
add("bad-mode",0x0121f000,14,1,0x14);
add("skipped-bad-mode",0x0121f000,0,1,0x14);
w(pc,0xeafffffe);
fs.writeFileSync(dir+"/status.gba",b);
fs.writeFileSync(dir+"/vectors",entries.join("\n")+"\n");

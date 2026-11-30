"use strict";
const fs=require("node:fs"),d=process.argv[2];
for(const [i,f,duty,envelope] of [[0,1750,2,0],[1,1899,1,0],[2,1750,2,1],[3,1750,0,0],[4,1750,3,0],[5,1750,2,0],[6,1500,2,0]]){
    const rom=Buffer.alloc(0x4000),w=(p,v)=>rom.writeUInt32LE(v>>>0,p);
    const reg=(off)=>0x04000000+off;
    const first=i>=5;
    const ops=[[0x84,0x0080],[0x80,first?0x1177:0x2277],[0x82,2]];
    if(first)ops.push([0x60,i===6?0x45:0]); // sweep: pace 4, increase, shift 5
    ops.push([first?0x62:0x68,0xf000|envelope*256|duty*64],[first?0x64:0x6c,0x8000|f]);
    w(0,0xea00007e);rom[0xb2]=0x96;
    let pc=0x200,pool=0x300;
    for(const [off,v] of ops){
        w(pc,0xe59f0000|(pool-pc-8));w(pool,reg(off));pool+=4;pc+=4;
        w(pc,0xe59f1000|(pool-pc-8));w(pool,v);pool+=4;pc+=4;
        w(pc,0xe1c010b0);pc+=4;
    }
    w(pc,0xeafffffe);
    fs.writeFileSync(d+"/psg-"+i+".gba",rom);
}

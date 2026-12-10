"use strict";
const fs=require("node:fs"),dir=process.argv[2];
for(const thumb of [false,true])for(const wait of [0,0x14])for(const extra of [0,8]){
    // Larger than EWRAM so mGBA does not classify this synthetic input as multiboot.
    const rom=Buffer.alloc(0x41000);
    const w=(off,v)=>rom.writeUInt32LE(v>>>0,off),h=(off,v)=>rom.writeUInt16LE(v,off);
    const arm=(a,t,c=14)=>w(a,(c<<28)|0x0a000000|(((t-a-8)>>2)&0xffffff));
    const tb=(a,t,c)=>h(a,(c===undefined?0xe000:0xd000|(c<<8))|(((t-a-4)>>1)&(c===undefined?0x7ff:0xff)));
    const loop=0x280,finish=0x380;
    let pool=0x460,pc=0x200;
    const lit=(r,v)=>{
        if(thumb)h(pc,0x4800|(r<<8)|((pool-((pc+4)&~3))>>>2));
        else w(pc,0xe59f0000|(r<<12)|(pool-pc-8));
        w(pool,v);pool+=4;pc+=thumb?2:4;
    };
    const op=(a,b)=>{if(thumb){h(pc,b);pc+=2;}else{w(pc,a);pc+=4;}};
    arm(0,0x200);rom[0xb2]=0x96;
    if(thumb){
        w(0x200,0xe59f0000);w(0x204,0xe12fff10);w(0x208,0x08000221);
        pc=0x220;
    }
    lit(0,0x04000204);lit(1,wait);op(0xe1c010b0,0x8001);
    lit(4,0x04000100);lit(1,0x00800000);op(0xe5841000,0x6021);
    op(0xe3a02040,0x2240);
    if(thumb)tb(pc,loop);else arm(pc,loop);
    pc=loop;
    for(let j=0;j<1+extra;j++)op(0xe1a00000,0x46c0);
    op(0xe2522001,0x3a01);
    if(thumb){tb(pc,loop,1);tb(pc+2,finish);}else{arm(pc,loop,1);arm(pc+4,finish);}
    pc=finish;
    op(0xe1d430b0,0x8823);
    lit(5,0x02000000);op(0xe5853000,0x602b);
    op(0xe3a01051,0x2151);op(0xe5851004,0x6069);
    lit(5,0x04000000);lit(6,0x0403);op(0xe1c560b0,0x802e);
    lit(5,0x06000000);op(0xe1c530b0,0x802b);op(0xe1c510b2,0x8069);
    op(0xe1a0600f,0x467e);op(0xe1a06c26,0x0e36);op(0xe1c560b4,0x80ae);
    if(thumb)tb(pc,pc);else arm(pc,pc);
    const name=(thumb?"thumb":"arm")+"-"+wait+"-"+extra;
    fs.writeFileSync(dir+"/"+name+".gba",rom);
}

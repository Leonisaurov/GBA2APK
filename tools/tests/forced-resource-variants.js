"use strict";
const fs=require("node:fs"),path=require("node:path"),dir=process.argv[2],ROM=0x08000000;
for(const [name,thumb,entry,arena,rareSeed,delta] of [
    ["arm",false,0x220,0x06002000,0x9fa5,0],
    ["thumb",true,0x282,0x06004000,0x568d,0x31]
]){
    const b=Buffer.alloc(0xd00),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const regular=entry+0x28,rare=entry+0x58,src=[0x820+delta,0x960+delta];
    // ROM resources are word aligned even when the consumer is Thumb
    // halfword-aligned. The layout/selector/data differ between builds.
    for(let i=0;i<2;i++)src[i]=(src[i]+3)&~3;
    const literal=(p,r,q,value)=>{
        if(thumb)h(p,0x4800|r<<8|((q-((p+4)&~3))/4));
        else w(p,0xe59f0000|r<<12|q-p-8);
        w(q,value);
    };
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59fc000);w(0x204,0xe12fff1c);w(0x208,ROM+entry+Number(thumb));
    literal(entry,1,(entry+16)&~3,rareSeed);
    if(thumb){
        h(entry+2,0x4288);
        h(entry+4,0xd000|((rare-entry-8)/2));
        h(entry+6,0xe000|((regular-entry-10)/2));
    }else{
        w(entry+4,0xe1500001);
        w(entry+8,0x0a000000|((rare-entry-16)/4));
        w(entry+12,0xea000000|((regular-entry-20)/4));
    }
    const common=Array.from({length:16},(_,i)=>(i*23+delta+8)&255);
    const uniqueA=(51+delta)&255,uniqueB=(164-delta)&255;
    const unusual=[...Array(8).fill(uniqueA),...Array(8).fill(uniqueB)];
    // A complete 16-byte literal LZ77 stream, versus two RLE runs.
    w(src[0],0x1010);b.set([0,...common.slice(0,8),0,...common.slice(8)],src[0]+4);
    w(src[1],0x1030);b.set([0x85,uniqueA,0x85,uniqueB],src[1]+4);
    for(const [i,begin,service] of [[0,regular,0x12],[1,rare,0x15]]){
        const step=thumb?2:4,pool=(begin+24)&~3;
        literal(begin,0,pool,ROM+src[i]);literal(begin+step,1,pool+4,arena);
        if(thumb){h(begin+4,0xdf00|service);h(begin+6,0xe7fe);}
        else{w(begin+8,0xef000000|service<<16);w(begin+12,0xeafffffe);}
    }
    fs.writeFileSync(path.join(dir,name+".gba"),b);
    fs.writeFileSync(path.join(dir,name+".expected"),[arena,rareSeed,...common,...unusual].join(" ")+"\n");
}

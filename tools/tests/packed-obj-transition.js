"use strict";
const fs=require("node:fs"),dir=process.argv[2],rom=0x08000000,tile=0x06010020,scratch=0x02001000;
for(const thumb of [false,true]){
    const b=Buffer.alloc(4096),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59fc000);w(0x204,0xe12fff1c);w(0x208,rom+0x240+Number(thumb));
    if(thumb){h(0x240,0x2801);h(0x242,0xd000|((0x340-0x246)/2));h(0x244,0xe000|((0x2c0-0x248)/2));}
    else{w(0x240,0xe3500001);w(0x244,0x0a000000|((0x340-0x24c)/4));w(0x248,0xea000000|((0x2c0-0x250)/4));}
    for(const [mode,start,src] of [[0,0x2c0,0x800],[1,0x340,0x900]]){
        let p=start,q=start+0x50;
        const op=(a,t)=>{if(thumb){h(p,t);p+=2;}else{w(p,a);p+=4;}};
        const load=(r,v)=>{op(0xe59f0000|(r<<12)|(q-p-8),0x4800|(r<<8)|((q-((p+4)&~3))/4));w(q,v);q+=4;};
        const svc=n=>op(0xef000000|(n<<16),0xdf00|n);
        load(0,rom+src);load(1,tile);svc(mode?0x15:0x12);
        load(0,rom+src+0x40);load(1,scratch);svc(mode?0x11:0x14);
        load(0,scratch);load(1,0x05000202);
        op(0xe1d020b0,0x8802);op(0xe1c120b0,0x800a);op(0xeafffffe,0xe7fe);
        if(mode){w(src,0x2030);b.set([0x8d,0,0x8d,0x11],src+4);
            w(src+0x40,0x0410);b.set([0,0xe0,0x03,0,0],src+0x44);}
        else{w(src,0x2010);for(let i=0;i<4;i++)b.fill(i<2?0x11:0,src+5+9*i,src+13+9*i);
            w(src+0x40,0x0430);b.set([3,0,0x7c,0,0],src+0x44);}
    }
    fs.writeFileSync(dir+"/"+(thumb?"thumb":"arm")+".gba",b);
}

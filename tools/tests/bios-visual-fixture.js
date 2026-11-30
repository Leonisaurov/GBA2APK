"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),dir=process.argv[2],
    inspect=require("../bios-visual-lowering").inspect, ROM=0x08000000, VIDEO=0x06000000;
const red=31,green=31<<5,blue=31<<10,white=0x7fff;
const fixtures=[
    {thumb:false,rle:false,size:10,stream:[8,31,0,224,3,0x30,3],want:[red,green,red,green,red,white]},
    {thumb:true,rle:false,size:9,stream:[8,31,0,224,3,0x20,3],want:[red,green,red,green,white,white]},
    {thumb:false,rle:true,size:6,stream:[0x82,0,0,124],want:[0,0,blue,0,white,white]},
    {thumb:true,rle:true,size:5,stream:[4,0,124,31,0,222],want:[blue,red,white,0,white,white]},
];
for(const [i,f] of fixtures.entries()){
    const b=Buffer.alloc(0x41000),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p),
          thumb=f.thumb,gbaSrc=0x1400+i*0x40,relative=i*0x22,dest=VIDEO+relative;
    w(0,0xea00007e);b[0xb2]=0x96;
    let pc=0x200,pool=0x400;
    if(thumb){w(0x200,0xe59f0000);w(0x204,0xe12fff10);w(0x208,0x08000221);pc=0x220;}
    const lit=(r,v)=>{
        if(thumb)h(pc,0x4800|(r<<8)|((pool-((pc+4)&~3))>>>2));
        else w(pc,0xe59f0000|(r<<12)|(pool-pc-8));
        const at=pool;w(pool,v);pool+=4;pc+=thumb?2:4;return at;
    };
    const op=(a,b)=>{if(thumb){h(pc,b);pc+=2;}else{w(pc,a);pc+=4;}};
    lit(4,0x04000000);lit(6,0x0403);op(0xe1c460b0,0x8026);
    lit(4,dest);lit(6,white);
    for(let k=0;k<6;k++)op(0xe1c460b0|2*k,0x8026|(k<<6));
    op(0xe3a03033,0x2333);
    const sourceLiteral=lit(0,ROM+gbaSrc),destLiteral=lit(1,dest);
    const swi=pc;
    op(f.rle?0xef150000:0xef120000,f.rle?0xdf15:0xdf12);
    lit(4,0x02000000);op(0xe5840000,0x6020);op(0xe5841004,0x6061);op(0xe5843008,0x60a3);
    op(0xeafffffe,0xe7fe);
    w(gbaSrc,(f.size<<8)|(f.rle?0x30:0x10));Buffer.from(f.stream).copy(b,gbaSrc+4);
    const p=inspect(b,swi,thumb);
    assert.ok(p);assert.equal(p.sourceEnd,ROM+gbaSrc+4+f.stream.length);
    const wram=Buffer.from(b);wram.writeUInt32LE(0x02000000,destLiteral);assert.equal(inspect(wram,swi,thumb),null);
    const bad=Buffer.from(b);bad[gbaSrc]^=1;assert.equal(inspect(bad,swi,thumb),null);
    const clobber=Buffer.from(b);clobber.fill(0,swi-(thumb?2:4),swi);assert.equal(inspect(clobber,swi,thumb),null);
    const over=Buffer.from(b);over.writeUInt32LE(VIDEO+0x17ffe,destLiteral);assert.equal(inspect(over,swi,thumb),null);
    const short=Buffer.from(b);short.writeUInt32LE(ROM+b.length-4,sourceLiteral);
    short.writeUInt32LE((f.size<<8)|(f.rle?0x30:0x10),b.length-4);
    assert.equal(inspect(short,swi,thumb),null);
    if(!f.rle){
        const pending=Buffer.from(b);pending[gbaSrc+11]=0;pending[gbaSrc+4+f.stream.length-1]=0;
        assert.equal(inspect(pending,swi,thumb),null);
    }
    fs.writeFileSync(dir+"/bios-"+i+".gba",b);
    const exp=[dest,p.sourceEnd,p.destEnd,f.rle?0x33:0,...f.want];
    fs.writeFileSync(dir+"/bios-"+i+".expect",exp.map(n=>n.toString(16)).join(" ")+"\n");
}

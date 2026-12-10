"use strict";

const assert=require("node:assert/strict"),{inspect}=require("../arm-counted-startup-copy");
const romBase=0x08000000;
const specs=[
    {entry:0x180,pre:0x140,a:0x345,b:0x02002301,src:1,dst:9,count:2,lanes:[10],size:1,
        slots:[0x140-8,0x25c],initOrder:["count","dst","src"],n:5},
    {entry:0x1d4,pre:0x150,a:0x398,b:0x03007ff0,src:0,dst:8,count:12,lanes:[4],size:4,
        slots:[0x250,0x19c],initOrder:["src","count","dst"],n:12},
    {entry:0x264,pre:0x21c,a:0x408,b:0x0203ffc0,src:11,dst:5,count:3,lanes:[0,2,7,12],size:4,
        slots:[0x230,0x3b0],initOrder:["dst","src","count"],n:64},
];
function fixture(s) {
    const rom=Buffer.alloc(0x500), w=(p,v)=>rom.writeUInt32LE(v>>>0,p),
        addr=p=>romBase+p, entry=addr(s.entry), predecessor=addr(s.pre),
        incoming=new Map(), n=s.n, loop=s.entry+12;
    for(let p=s.entry;p<=s.entry+24;p+=4)incoming.set(addr(p),{
        complete:true,from:new Set((p===s.entry?[s.pre]:p===loop?[p-4,p+12]:[p-4]).map(addr)),
    });
    const mask=s.lanes.reduce((acc,r)=>acc|(1<<r),0), stride=s.size*s.lanes.length;
    w(s.pre,0xea000000|(((s.entry-(s.pre+8))>>>2)&0xffffff));
    const lit=(r,p,slot)=>0xe51f0000|(r<<12)|(slot>=p+8?1<<23:0)|Math.abs(slot-(p+8));
    s.initOrder.forEach((role,i)=>{
        const p=s.entry+i*4,r=s[role];
        if(role==="count") {
            // Rotated immediates are a real alternative encoding of small counts.
            w(p,0xe3a00000|(r<<12)|(n===64?0xd01:0x100+n*4));
        } else w(p,lit(r,p,s.slots[role==="src"?0:1]));
    });
    w(s.slots[0],addr(s.a));w(s.slots[1],s.b);
    for(let p=0;p<n;p++)rom[s.a+p]=(p*173+37)&255;
    const byte=s.size===1?1<<22:0;
    if(s.lanes.length===1){
        w(loop,0xe4900000|byte|(s.src<<16)|(s.lanes[0]<<12)|stride);
        w(loop+4,0xe4800000|byte|(s.dst<<16)|(s.lanes[0]<<12)|stride);
    }else {
        w(loop,0xe8b00000|(s.src<<16)|mask);w(loop+4,0xe8a00000|(s.dst<<16)|mask);
    }
    w(loop+8,0xe2500000|(s.count<<16)|(s.count<<12)|stride);
    w(loop+12,0x1afffffb);
    w(loop+16,0xeafffffe);
    const claim={start:addr(s.a),end:addr(s.a)+n,kind:"initialized-data"};
    const opts={entry,predecessor,incoming,owns:({start,end,kind})=>
        start===claim.start && end===claim.end && kind===claim.kind};
    return {rom,w,opts,loop,stride};
}
for(const s of specs){
    const {rom,opts,loop,stride}=fixture(s);
    assert.deepEqual(inspect(rom,opts),{
        kind:s.lanes.length===1?"scalar-post-index":"multiple-increment-after",
        entry:romBase+s.entry,load:romBase+loop,store:romBase+loop+4,exit:romBase+loop+16,
        source:romBase+s.a,destination:s.b,bytes:s.n,iterations:s.n/stride,bytesPerIteration:stride,
        lanes:s.lanes,registers:{src:s.src,dst:s.dst,count:s.count},
    });
}
const expectRefusal=(spec, edit)=>{
    const f=fixture(spec); edit(f);
    assert.equal(inspect(f.rom,f.opts),null,edit.toString());
};
const idx=(s,r)=>s.entry+s.initOrder.indexOf(r)*4;
const editOp=(f,p,change)=>f.w(p,change(f.rom.readUInt32LE(p)));
const ops=[
    ({opts})=>opts.owns=null,
    ({opts})=>opts.owns=()=>false,
    ({opts})=>opts.owns=()=>1,
    ({opts})=>opts.incoming.delete(opts.entry+12),
    ({opts})=>opts.incoming.get(opts.entry+8).complete=false,
    ({opts})=>opts.incoming.get(opts.entry+8).from.add(opts.predecessor),
    ({opts})=>opts.incoming.get(opts.entry+12).from.delete(opts.entry+24),
    ({opts})=>opts.entry+=2,
    ({opts})=>opts.predecessor=opts.entry+4,
    f=>editOp(f,f.loop,x=>x^0x10000000), // conditional transfer
    f=>editOp(f,f.loop+8,x=>x^0x00100000), // SUB leaves flags untouched
    f=>editOp(f,f.loop+8,x=>x^0x1000), // wrong counter destination
    f=>editOp(f,f.loop+8,x=>x^1), // different decrement
    f=>editOp(f,f.loop+12,x=>x^0x10000000), // condition
    f=>editOp(f,f.loop+12,x=>x^1), // wrong BNE target
    f=>editOp(f,idx(specs[1],"count"),x=>x&0xfffff000), // zero count
    f=>editOp(f,idx(specs[1],"count"),x=>x&0xfffff000|11), // remainder
    f=>f.w(specs[1].slots[0],0x0a000398), // mirror unsupported
    f=>f.w(specs[1].slots[0],0x08000399), // unaligned
    f=>f.w(specs[1].slots[1],0x03007ff4), // saved IRQ slots
    f=>f.w(specs[1].slots[1],0x0300fff0), // WRAM mirror
    f=>f.w(specs[1].slots[1],0x04000000), // I/O destination
    f=>{f.w(specs[1].slots[0],romBase+specs[1].entry);f.opts.owns=()=>true;},
    f=>{f.w(specs[1].slots[0],romBase+specs[1].slots[0]);f.opts.owns=()=>true;},
    f=>{f.w(specs[1].slots[0],romBase+specs[1].pre);f.opts.owns=()=>true;},
    f=>{f.w(specs[1].slots[0],romBase+0x4fc);f.opts.owns=()=>true;},
    f=>{f.w(specs[1].slots[0],romBase+0xc4);f.opts.owns=()=>true;},
    f=>f.w(specs[1].entry,0xe51f0000|((specs[1].entry+8)-0xc4)), // GPIO literal
    f=>editOp(f,f.loop,x=>x|0x00200000), // unprivileged postindex
    f=>editOp(f,f.loop,x=>x|0x01000000), // preindex
    f=>editOp(f,f.loop+4,x=>x|0x00400000), // store byte but load word
    f=>editOp(f,f.loop+4,x=>x^0x1000), // mismatched data register
    f=>editOp(f,f.loop,x=>x^4), // zero increment
    f=>editOp(f,f.loop,x=>x^0x00800000), // downward scalar copy unsupported
];
for(const op of ops)expectRefusal(specs[1],op);
const block=[
    f=>editOp(f,f.loop,x=>x&~0x00200000), // no writeback
    f=>editOp(f,f.loop,x=>x|0x00400000), // S-bit
    f=>editOp(f,f.loop+4,x=>x^1), // mismatched list
    f=>{editOp(f,f.loop,x=>x|1<<11);editOp(f,f.loop+4,x=>x|1<<11);}, // source in list
    f=>{editOp(f,f.loop,x=>x|1<<15);editOp(f,f.loop+4,x=>x|1<<15);}, // PC in list
    f=>{editOp(f,f.loop,x=>x&~0xffff);editOp(f,f.loop+4,x=>x&~0xffff);},
    f=>{editOp(f,f.loop,x=>x|0x01000000);editOp(f,f.loop+4,x=>x|0x01000000);}, // IB vs IA
];
for(const op of block)expectRefusal(specs[2],op);
console.log(`ARM counted startup copy: byte, word and multiword forms across 3 layouts; ${ops.length+block.length} refusals`);

"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),
    api=require("../palette-buffer-copy");
const out=process.argv[2];let fixtures=0;
const ROM=0x08000000;
for(const [start,p,asset,pool,frame,rate,minus,slots] of [
    [0x2fa,0x2f12,0x5200,0x2fc0,0x1e80,75,88,[39,107,132,41]],
    [0x120,0x3adc,0x6a00,0x3b50,0xc40,28,128,[61,95,151,30]]
]){
    const b=Buffer.alloc(0x8000),h=(at,v)=>b.writeUInt16LE(v,at),w=(at,v)=>b.writeUInt32LE(v>>>0,at);
    const seq=(at,a)=>a.forEach((v,i)=>h(at+2*i,v));
    const [dst,limit,base,seed]=slots;
    const literal=(at,r,q,value)=>{h(at,0x4800|(r<<8)|((q-((at+4)&~3))/4));w(q,value);};
    const frameSlot=(start+0x20)&~3,seedStore=start+0x82,scale=start+0xa0,
        limitStore=start+0x400,dstStore=start+0x502,bytes=rate*8-minus;
    seq(start,[0xb5f0,0xaf03,0,0x44b5]);literal(start+4,6,frameSlot,-frame);
    seq(seedStore,[0x2000|rate,0x9000|seed]);
    seq(scale,[0x9800|seed,0x00c1,0x1800,0x9100|base]);
    seq(limitStore,[0x9800|base,0x3800|minus,0x9000|limit]);
    seq(dstStore,[0x2005,0x9061,0x0600,0x9000|dst]);
    h(p-6,0x9b00|dst);literal(p-4,4,pool,ROM+asset);h(p-2,0x9d00|limit);
    seq(p,[0x5ba0,0x5398,0x1998,0x19a1]);
    for(let i=1;i<16;i++){
        const r=i===15?1:2;seq(p+4+4*i,[0x8808|(i<<6)|r,0x8000|(i<<6)|r]);
    }
    seq(p+68,[0x3620,0x42b5,0xd1da]);
    const colors=Array.from({length:bytes/2},(_,i)=>(i*983+start)%32768);
    colors.forEach((v,i)=>h(asset+2*i,v));h(asset+bytes,0xffff);
    const found=api.prepareUnrolledRows(b);
    assert.deepEqual(found.rows.get(ROM+asset),colors);
    assert.equal(found.sites.size,16);
    assert.match(found.sites.get(ROM+p),/R\[4\]\+R\[6\],R\[3\],R\[4\],R\[6\],R\[5\]/);
    assert.match(found.sites.get(ROM+p+64),/R\[1\]\+30,R\[3\],R\[4\],R\[6\],R\[5\]/);
    if(out){
        const fixture=path.join(out,"palette-large-frame-"+(fixtures++));
        fs.mkdirSync(fixture);
        api.emit(fixture,[],new Map(),found.rows);
        fs.writeFileSync(path.join(fixture,"expected"),[ROM+asset,bytes,...colors].join(" ")+"\n");
    }
    for(const [at,op] of [[start+6,0x4468],[frameSlot,1],[p-100,0xb500],[dstStore,0x2004],
        [p-2,0x9d00|((limit+1)&255)],[p+2,0x5358],[p+70,0x42bd],[p+72,0xd1db],[asset+bytes-2,0x8000]]){
        const bad=Buffer.from(b); bad.writeUInt16LE(op,at);
        assert.equal(api.prepareUnrolledRows(bad).sites.size,0);
    }
}
if(out){
    const stub=Buffer.alloc(0x8000);
    stub.writeUInt32LE(0xea00007e,0);stub[0xb2]=0x96;
    stub.writeUInt32LE(0xeafffffe,0x200);
    fs.writeFileSync(path.join(out,"stub.gba"),stub);
}
console.log("PASS swapped palette loops in two large stack frames; exact bounds and 18 rejecting mutations");

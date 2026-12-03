"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../q8-sine-lowering");
const dir=process.argv[2],ROM=0x08000000;
for(const [id,fn,tab] of [[0,0x240,0x356],[1,0x278,0x474]]){
    const b=Buffer.alloc(0x900),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const pool=fn+32,base=ROM+tab,r=id?3:1,ldAt=fn+(id?6:8);
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,ROM+fn+1);
    h(fn,0x4800|(r<<8)|((pool-((fn+4)&~3))/4));w(pool,base);
    h(fn+2,0x0040); // scale index to bytes
    if(id){h(fn+4,0x2000|2<<8);h(ldAt,0x5e00|0<<6|3<<3|1);}
    else{h(fn+4,0x1840);h(fn+6,0x2800);h(ldAt,0x8800);}
    h(ldAt+2,0x277d);h(ldAt+4,0xe7fe);
    for(let i=0;i<320;i++){
        const v=i%64===0?[0,256,0,-256][(i>>6)&3]:Math.trunc(Math.sin(i*Math.PI/128)*256);
        h(tab+2*i,v&65535);
    }
    const out=api.prepare(b);
    assert.equal(out.size,1);assert.match(out.get(ROM+ldAt),new RegExp(`0x${base.toString(16)},${Boolean(id)}`));
    for(const reject of [
        x=>x.writeUInt16LE(0,tab+318*2),x=>x.writeUInt16LE(255,tab+128),
        x=>x.writeUInt32LE(base+1,pool),x=>x.writeUInt32LE(ROM+0x800,pool),
        x=>x.writeUInt16LE(0xe000,fn+2), x=>x.writeUInt16LE(0x2000|r<<8,fn+2),
        x=>x.writeUInt16LE(0x7800,ldAt)
    ]){const bad=Buffer.from(b);reject(bad);assert.equal(api.prepare(bad).size,0);}
    fs.writeFileSync(`${dir}/q8-sine-${id}.gba`,b);
    fs.writeFileSync(`${dir}/q8-sine-${id}.expect`,[base,id,ROM+fn].join(" ")+"\n");
}
console.log("PASS two proven unsigned/signed Q8 lookups, 320 cell checks each and 14 rejecting mutations");

// Fixed-point updates may separate two accesses to the same verified
// table. Relocate both the table and its surviving base register.
for(const [start,table,base,offset,x,y,z] of [
    [0x240,0x414,4,0,1,2,3],[0x2e0,0x4a0,7,1,0,3,5]]){
    const b=Buffer.alloc(0xa00),h=(p,v)=>b.writeUInt16LE(v,p),pool=start+44;
    const bind=0x4800|(base<<8)|((pool-((start+4)&~3))/4);
    h(start,bind);b.writeUInt32LE(ROM+table,pool);
    for(let i=0;i<320;i++){
        const v=i%64===0?[0,256,0,-256][(i>>6)&3]:Math.trunc(Math.sin(i*Math.PI/128)*256);
        h(table+2*i,v&65535);
    }
    h(start+2,0x0040|(offset<<3)|offset); // aligned live index
    h(start+4,0x5e00|(offset<<6)|(base<<3)|x);
    h(start+6,0x4340|(y<<3)|x); // fixed-point product
    h(start+8,0x1200|(x<<3)|x); // arithmetic shift
    h(start+10,0x4240|(x<<3)|z); // negate scalar result
    h(start+12,0x4280|(z<<3)|base); // comparison of base does not clobber it
    h(start+14,0x5e00|(offset<<6)|(base<<3)|z);
    h(start+16,0xe7fe);
    const first=ROM+start+4,second=ROM+start+14;
    assert.deepEqual([...api.prepare(b).keys()],[first,second]);
    for(const op of [0x4340|(y<<3)|base,0x4240|(x<<3)|base,0x2000|(base<<8),0xe000]){
        const m=Buffer.from(b);m.writeUInt16LE(op,start+10);
        assert.deepEqual([...api.prepare(m).keys()],[first]);
    }
}
console.log("PASS two relocated fixed-point corridors; scalar ALU keeps unrelated base but invalidates overwritten destination");

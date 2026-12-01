"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),ROM=0x08000000,out=process.argv[2],
    inspect=require("../bounded-scalar-fields").inlineAllocatedAscii;
for(const [id,e,heap,fill,size,off,txt] of [[0,0x230,0x520,0x8a0,96,80,"FLAG_END"],[1,0x2a2,0x548,0x8d0,120,108,"WORD_321"]]){
    const b=fs.readFileSync(out+"/reused-ascii-"+id+".gba"),s=e+2,p=s+40,ref=(e+0x160)&~3,q=p+106,source=0xb20+id*0x30,stop=p+124,stub=0xa20;
    const h=(q,v)=>b.writeUInt16LE(v,q),w=(q,v)=>b.writeUInt32LE(v>>>0,q),seq=(q,...a)=>a.forEach((v,i)=>h(q+2*i,v));
    const lit=(q,r,at,v)=>{h(q,0x4800|r<<8|((at-((q+4)&~3))>>>2));w(at,v);};
    const bl=(q,t)=>{const n=(t-q-4)>>1;seq(q,0xf000|((n>>11)&2047),0xf800|(n&2047));};
    lit(e,7,ref,size);h(s,0x0038);h(s+6,0x0005);h(s+8,0x003a);
    lit(s+16,3,ref+4,36);h(s+22,0x18e8);
    lit(p-12,6,ref+8,ROM+source);h(p-10,0x0030);lit(p-8,3,ref+12,32);lit(p-4,3,ref+16,off);
    seq(p-2,0x18eb,0xc806,0xc306,0x7802,0x701a);
    seq(p+8,0x9b02,0x4680,0x601d,0,0,0x9b02,0x681b,0x781b,0x001a,0x3a4e,0x2400,0x2a03,0,
        0x3203,0x2a02,0xd801,0,0,0x2b53,0,0x0038,0x2b52,0xd101,0,0,0,0,0x0005,0x003a,0x0021,0,0,0,
        0x18ef,0x2210,0x0021,0x0038,0,0,0x464b,0x613c,0x617c,0x61bc,0x61fc,0x623c,0x50ec,0,
        0x62bc,0x18eb,0xce06,0xc306,0x4642,0x7812,0x701a,0xe7fe);
    h(p+32,0xd900|((stop-p-36)>>1));h(p+46,0xd000|((stop-p-50)>>1));h(stop,0xe7fe);h(stub,0x4770);
    for(const j of [14,40,54])bl(p+j,stub);
    bl(p+58,heap);bl(p+68,fill);bl(p+82,fill);
    lit(p+72,3,ref+20,36);lit(p+100,3,ref+24,off);
    const plan=inspect(b).plans;
    assert.deepEqual(plan.map(x=>x.site),[ROM+p,ROM+q]);
    for(const edit of [
        x=>x.writeUInt16LE(0x4681,p+10),x=>x.writeUInt16LE(0x464a,q+4),
        x=>x.writeUInt16LE(0xd900,p+32),x=>x.writeUInt16LE(0x2211,p+76),
        x=>x.writeUInt32LE(off-4,ref+24),x=>x.writeUInt32LE(40,ref+20),
    ]){const x=Buffer.from(b);edit(x);assert.deepEqual(inspect(x).plans.map(v=>v.site),[ROM+p]);}
    fs.writeFileSync(`${out}/retained-ascii-${id}.gba`,b);
    fs.writeFileSync(`${out}/retained-ascii-${id}.expect`,[ROM+p+86,ROM+p+116,ROM+source,size,off,txt].join(" ")+"\n");
}
console.log("PASS two relocated retained ASCII paths and 12 rejecting mutations");

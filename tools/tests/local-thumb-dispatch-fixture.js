"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),dir=process.argv[2];
const {inspect}=require("../local-thumb-dispatch"),ROM=0x08000000;
for(const [i,rd,base,n,pad,adr,bound] of [
    [0,0,1,2,0],[1,3,4,5,4],[2,5,6,9,8],
    [3,0,1,4,4,false,true],[4,5,6,6,0,true,true],[5,3,4,3,0,true,false],
]){
    const buf=Buffer.alloc(2048);
    const w=(at,x)=>buf.writeUInt32LE(x>>>0,at),h=(at,x)=>buf.writeUInt16LE(x,at);
    w(0,0xea00007e);buf[0xb2]=0x96;
    w(0x200,0xe59f0000);w(0x204,0xe12fff10);w(0x208,ROM+0x221);
    const pc=0x220+(bound?8:0),p=pc+6,pool=((p+7)&~3)+pad,
        table=pool+(adr?0:4),first=table+4*n+(bound?8:0),
        fallback=bound?first+n*4+4:0;
    if(bound){
        h(pc-8,0x2b00);h(pc-6,0xd101); // R3 distinto de cero: entrada directa al despacho.
        h(pc-4,0x2a00|(n-1));
        h(pc-2,0xd800|((fallback-(pc+2))/2));
        h(fallback,0x277f);h(fallback+2,0xe7fe);
    }
    h(pc,0x0090|rd);
    h(pc+2,(adr?0xa000:0x4800)|(base<<8)|((pool-(p&~3))/4));
    h(pc+4,0x1800|(i&1?((rd<<6)|(base<<3)):((base<<6)|(rd<<3)))|rd);
    h(p,0x6800|(rd<<3)|rd);h(p+2,0x4687|(rd<<3));
    if(!adr)w(pool,ROM+table);
    const markers=[],targets=[];
    for(let slot=0;slot<n;slot++){
        const at=first+4*slot,id=80+slot+i*16;
        w(table+4*slot,ROM+at);h(at,0x2700|id);h(at+2,0xe7fe);
        markers.push(id);targets.push(ROM+at);
    }
    assert.deepEqual(inspect(buf,p),{rd,table:ROM+table,targets,fallback:bound?ROM+fallback:null});
    const invalid=change=>{const bad=Buffer.from(buf);change(bad);assert.equal(inspect(bad,p),null);};
    invalid(b=>b.writeUInt16LE(0x4700|(rd<<3),p+2));
    invalid(b=>b.writeUInt32LE(ROM+first+1,table+4));
    invalid(b=>b.writeUInt32LE(ROM+table,table+4));
    invalid(b=>{
        if(adr)b.writeUInt16LE(0xb000|(base<<8),pc+2);
        else b.writeUInt32LE(ROM+table+4,pool);
    });
    invalid(b=>b.writeUInt16LE(0x0050|rd,pc));
    if(bound){
        invalid(b=>b.writeUInt16LE(0x2a3f,pc-4));
        invalid(b=>b.writeUInt16LE(0x2900|(n-1),pc-4));
        invalid(b=>b.writeUInt16LE(0xd800|((table-(pc+2))/2),pc-2));
    }
    fs.writeFileSync(`${dir}/thumb-local-${i}.gba`,buf);
    fs.writeFileSync(`${dir}/thumb-local-${i}.expect`,[rd,first,fallback,...markers].join(" ")+"\n");
}

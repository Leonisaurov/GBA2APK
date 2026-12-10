"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),{allocationSizes}=require("../obj-pivot-layout");
const dir=process.argv[2],ROM=0x08000000;
const sizes=[[8,8],[16,16],[32,32],[64,64],[16,8],[32,8],[32,16],[64,32],[8,16],[8,32],[16,32],[32,64]]
    .map(([w,h])=>w*h/2);
for(const [id,read,base,sink] of [[0,0x290,0x540,0x350],[1,0x2c0,0x588,0x3f8],[2,0x2e2,0x608,0x472]]){
    const rom=Buffer.alloc(0x760),w=(p,v)=>rom.writeUInt32LE(v>>>0,p),h=(p,v)=>rom.writeUInt16LE(v,p);
    const ops=(p,words)=>words.forEach((op,i)=>h(p+2*i,op));
    const literal=(p,r,q,v)=>{h(p,0x4800|r<<8|((q-((p+4)&~3))/4));w(q,v);};
    const branch=(p,to)=>{const d=to-p-4;ops(p,[0xf000|((d>>12)&2047),0xf800|((d>>1)&2047)]);};
    const pool=(read+0x38)&~3,ram=0x020014a0+id*64,release=id!==2;
    w(0,0xea00007e);rom[0xb2]=0x96;w(0x200,0xe59fc000);w(0x204,0xe12fff1c);w(0x208,ROM+read+1);
    if(release){
        const r=id?5:7;
        if(id)ops(read-44,[0x2008,0x9001,0xe004,0x1c76,0x9804,0x4286,0xd100,0xe100,0x00b0,0x9903,0x580d]);
        else h(read-24,r);
        ops(read-22,[id?0x6800|(r<<3):0x6800,0x1e40,0x6000|(r<<3),0xd132,0x68c0|(r<<3),
            0x0140,0,0x1841,0x7c00|(r<<3),0x0080,0,0x5813]);
        literal(read-10,1,pool+4,0x06010000);literal(read-2,2,pool,ROM+base);
        if(id){literal(read+2,0,pool+8,ram);h(read+4,0x9a01);}
        else{literal(read+2,6,pool+8,ram);ops(read+4,[0x2208,0x0030]);}
        branch(read+(id?6:8),sink);
        ops(sink,[0xb5f0,0xaf03,0xb085,0x9303,0x2a04,0xb404,0xbc40,0xd800,0x2604,0x1e73,0x4033,0x1e5c,0x41a3,0xe7fe]);
    }else{
        ops(read-10,[0x9b04,0x7b18,0x9010,0x0080,0,0x580a,0x685e,0x689c,0,0x2108,0x0028]);
        literal(read-2,1,pool,ROM+base);literal(read+6,5,pool+8,ram);
        branch(read+12,sink);
        ops(sink,[0xb5f0,0xaf03,0xb087,0x0006,0x2904,0xb402,0xbc20,0xd800,0x2504,0x1e6c,0x402c,0x1e60,0x4184,0xe7fe]);
    }
    sizes.forEach((n,i)=>w(base+4*i,n));
    assert.deepEqual([...allocationSizes(rom).keys()],[ROM+read]);
    for(const [p,val,width] of [[base+44,512,4],[pool,ROM+base+4,4],[pool+8,0x04000000,4],[read-4,0x00c0,2],
        [sink+16,0x2704,2],[release?read-8:read+8,0x2104,2]]){
        const bad=Buffer.from(rom);
        if(width===4)bad.writeUInt32LE(val>>>0,p);else bad.writeUInt16LE(val,p);
        assert.equal(allocationSizes(bad).size,0);
    }
    fs.writeFileSync(`${dir}/obj-alloc-${id}.gba`,rom);
    fs.writeFileSync(`${dir}/obj-alloc-${id}.expect`,[ROM+read+1,ROM+base,release?2:1,release?3:2,...sizes].join(" ")+"\n");
}
console.log("PASS calculated OBJ sizes, two releases and one allocation, with 18 rejected variants");

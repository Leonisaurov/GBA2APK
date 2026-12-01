"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),D=require("../local-arm-dispatch");
const base=0x08000000,dir=process.argv[2];
for(const [i,[origin,dst,ptr,cur,key,val,field,remap,keys,reset]] of [
    [0x1ac,1,0,4,3,5,0x03000210,0x720,[0,3,7],5],
    [0x368,8,6,9,2,4,0x020003c0,0xac0,[1,4,0,6],9],
].entries()){
    const b=Buffer.alloc(0x2600),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const caller=origin,consumer=origin+0x180,publisher=origin+0x78,clamp=publisher+40,
        resetter=publisher-28,lpool=consumer+44,table=remap+4*keys.length,mark=12,delta=8;
    const lit=(a,r,pool)=>{const off=pool-a-8;return (off>=0?0xe59f0000:0xe51f0000)|(r<<12)|Math.abs(off);};
    const put=(a,...ops)=>ops.forEach((o,k)=>w(a+4*k,o));
    const cases=keys.concat(reset),mov=(r,v)=>0xe3a00000|(r<<12)|v;
    w(0,0xea000000|((caller-8)>>>2));b[0xb2]=0x96;
    put(lpool,field,field+delta,base+remap,base+table);
    put(caller,lit(caller,ptr,lpool),0xe5900000|(ptr<<16)|(dst<<12),0xeb000000|((consumer-caller-16)>>>2));
    put(resetter,lit(resetter,cur,lpool),mov(mark,1),mov(key,reset),0xe5c00000|(cur<<16)|(key<<12));
    put(publisher,lit(publisher,ptr,lpool+8),lit(publisher+4,cur,lpool+4),
        0xe5d00000|(cur<<16)|(key<<12),0xe2400000|(cur<<16)|(cur<<12)|delta,
        0xe0800100|(ptr<<16)|(ptr<<12)|key,0xe5900000|(ptr<<16)|(val<<12),
        mov(mark,1),0xe5c00000|(cur<<16)|(val<<12));
    put(clamp,lit(clamp,cur,lpool+4),0xe5d00000|(cur<<16)|(key<<12),0xe1a00000|(val<<12)|key,
        0xe3100040,0x0a000002,0xe2500001|(key<<16)|(key<<12),0x43a00000|(key<<12),0x53a00001|(mark<<12),
        0xe3100080,0x0a000003,0xe2800001|(key<<16)|(key<<12),0xe3500000|(key<<16)|(keys.length-1),
        0xc3a00000|(key<<12)|(keys.length-1),0xd3a00001|(mark<<12),0xe5c00000|(cur<<16)|(key<<12));
    put(consumer,0xe1a00100|(dst<<12)|dst,lit(consumer+4,ptr,lpool+12),0xe0800000|(ptr<<16)|(ptr<<12)|dst,
        0xe5900000|(ptr<<16)|(dst<<12),0xe1a0f000|dst);
    put(remap,...keys);
    const want=Array(Math.max(...cases)+1).fill(null);
    for(const [n,slot] of cases.entries()){
        const at=base+remap+0x180+8*n;
        want[slot]=at;w(table+4*slot,at);
        put(at-base,mov(mark,0x30+slot),0xeafffffe);
    }
    const plans=D.find(b);assert.equal(plans.length,1);assert.deepEqual(plans[0].targets,want);
    assert.deepEqual(plans[0].publisher.slots,keys);
    assert.equal(plans[0].publisher.site,base+publisher+20);
    for(const [at,v] of [[consumer,0xe1a00000|(dst<<12)|dst],[consumer+16,0xe12fff10|dst],
        [caller+8,0xe1a00000],[lpool,0x04000000],[publisher+28,0xe5c00000|(cur<<16)|(val<<12)|1],
        [clamp+52,0xe3a00000|(key<<12)],[clamp+44,0xe3500000|(key<<16)|15],[remap,32],
        [table+4*keys[0],base+remap+2],[resetter+12,0xe1a00000]]){
        const bad=Buffer.from(b);bad.writeUInt32LE(v>>>0,at);assert.deepEqual(D.find(bad),[],"mutation "+at.toString(16));
    }
    const stem=dir+"/outlined-"+i;
    fs.writeFileSync(stem+".gba",b);
    fs.writeFileSync(stem+".args",[dst,ptr,field,base+table,Math.max(...cases)+1,base+remap,key,cur,val,keys.length,...keys,
        ...cases.flatMap((slot,n)=>[slot,base+remap+0x180+8*n])].join(" ")+"\n");
}

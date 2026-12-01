"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../crt-resource-audit");
const out=process.argv[2],ROM=0x08000000;
for(const [id,target,base,regs,wb,wide,thumb] of [
    [0,0x02004000,4,[0,2,5],false,true,false],
    [1,0x03002940,9,[1,3,7],true,false,true],
]){
    const b=Buffer.alloc(0x1800),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const start=0x200+id*0x40,site=start+16,src=0x900+id*0x100,pool=start+0x40,marker=0x6b+id;
    const port=0x040000d4,control=(wide?0x84000008:0x80000010),mask=regs.reduce((m,r)=>m|1<<r,0);
    const values=[port,ROM+src,target,control],registers=[base,...regs],ld=(p,reg,q)=>w(p,0xe59f0000|reg<<12|(q-p-8));
    w(0,0xea000000|(start-8)/4);b[0xb2]=0x96;
    [2,0,3,1].forEach((k,j)=>{ld(start+4*j,registers[k],pool+4*k);w(pool+4*k,values[k]);});
    w(site,0xe8800000|Number(wb)<<21|base<<16|mask);
    ld(site+4,12,pool+16);w(pool+16,target+Number(thumb));w(site+8,0xe1a0e00f);w(site+12,0xe12fff1c);w(site+16,0xeafffffe);
    if(thumb){h(src,0x2600|marker);h(src+2,0x4770);}else{w(src,0xe3a06000|marker);w(src+4,0xe12fff1e);}
    const prove=x=>api.proveArmStartupBanks(x).filter(p=>p.dma);
    const p=prove(b);
    assert.equal(p.length,1);
    assert.equal(p[0].site,ROM+site);assert.equal(p[0].argumentsFrom,"arm-stm-literals");
    assert.equal(p[0].dest,target);assert.deepEqual(p[0].entryPoints,[target+Number(thumb)]);
    for(const mutate of [
        x=>x.writeUInt32LE(0x040000c8,pool),
        x=>x.writeUInt32LE((control|0x10000000)>>>0,pool+12),
        x=>x.writeUInt32LE(0x03007ff4,pool+8),
        x=>x.writeUInt32LE((0xe8900000|base<<16|mask)>>>0,site),
        x=>x.writeUInt32LE((0xe8800000|base<<16|mask|1<<base)>>>0,site),
        x=>x.writeUInt32LE(0x02000000,pool+16),
    ]){const bad=Buffer.from(b);mutate(bad);assert.equal(prove(bad).length,0);}
    fs.writeFileSync(out+"/stm-"+id+".gba",b);
    fs.writeFileSync(out+"/stm-"+id+".expect",[target,marker,thumb?4:8,base,wb?port+12:port,wide?8:16,ROM+src,...regs].join(" ")+"\n");
}
console.log("PASS two ARM store-multiple DMA3 producers and 12 refusing mutations");
for(const id of [2,3]){
    const b=Buffer.alloc(0x1800),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const start=0x300+id*0x40,src=0xa00+id*0x100,pool=start+0x60,marker=0x73+id;
    const thumb=id===2,base=thumb?9:8,value=thumb?3:7,port=0x040000d4,dest=thumb?0x02002000:0x03002000,
        ctrl=thumb?0x84000008:0x80000010;
    let p=start;
    const ld=(r,a)=>{w(p,0xe59f0000|r<<12|(a-p-8));p+=4;};
    const store=(r,offset)=>{const at=p;w(p,0xe5800000|base<<16|r<<12|offset);p+=4;return at;};
    const move=(rd,rm)=>{w(p,0xe1a00000|rd<<12|rm);p+=4;};
    w(0,0xea000000|(start-8)/4);b[0xb2]=0x96;
    w(pool,port);w(pool+4,ROM+src);w(pool+8,dest);w(pool+12,ctrl);
    let srcAt,dstAt;
    if(thumb){
        ld(base,pool);ld(value,pool+4);srcAt=store(value,0);
        ld(value,pool+8);dstAt=store(value,4);ld(value,pool+12);
    }else{
        ld(5,pool);move(base,5);ld(0,pool+8);move(2,0);dstAt=store(2,4);
        ld(0,pool+4);srcAt=store(0,0);ld(1,pool+12);move(value,1);
    }
    const site=store(value,8);
    ld(12,pool+16);w(pool+16,dest+Number(thumb));w(p,0xe1a0e00f);w(p+4,0xe12fff1c);w(p+8,0xeafffffe);
    if(thumb){h(src,0x2600|marker);h(src+2,0x4770);}else{w(src,0xe3a06000|marker);w(src+4,0xe12fff1e);}
    const prove=x=>api.proveArmStartupBanks(x).filter(p=>p.dma);
    const plan=prove(b);
    assert.equal(plan.length,1);assert.equal(plan[0].argumentsFrom,"arm-str-slice");assert.equal(plan[0].site,ROM+site);
    assert.deepEqual(plan[0].entryPoints,[dest+Number(thumb)]);
    for(const [slot,word] of [[pool,port-12],[pool+8,0x03007ff4],[pool+12,ctrl|0x10000000],
        [dstAt,b.readUInt32LE(dstAt)&~4],[srcAt,b.readUInt32LE(srcAt)&0x0fffffff],[pool+16,0x02000000]]){
        const bad=Buffer.from(b);bad.writeUInt32LE(word>>>0,slot);assert.equal(prove(bad).length,0);
    }
    fs.writeFileSync(out+"/stm-"+id+".gba",b);
    fs.writeFileSync(out+"/stm-"+id+".expect",[dest,marker,thumb?4:8,base,port,ctrl&65535,ROM+src,
        0,0,value,1].join(" ")+"\n");
}
console.log("PASS two ARM separate-store DMA3 producers and 12 refusing mutations");

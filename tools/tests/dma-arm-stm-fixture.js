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
for(const id of [2,3,4,5]){
    const b=Buffer.alloc(0x1800),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const start=0x300+id*0x40,src=0xa00+id*0x100,pool=start+0x60,marker=0x73+id;
    const thumb=(id&1)===0,base=thumb?9:8,value=thumb?3:7,port=0x040000d4,dest=thumb?0x02002000:0x03002000,
        ctrl=thumb?0x84000008:0x80000010;
    let p=start;
    const ld=(r,a)=>{w(p,0xe59f0000|r<<12|(a-p-8));p+=4;};
    const store=(r,offset)=>{const at=p;w(p,0xe5800000|base<<16|r<<12|offset);p+=4;return at;};
    const move=(rd,rm)=>{w(p,0xe1a00000|rd<<12|rm);p+=4;};
    const imm=(op,r,s,i)=>{const at=p;w(p,0xe2000000|op<<21|s<<16|r<<12|i);p+=4;return at;};
    w(0,0xea000000|(start-8)/4);b[0xb2]=0x96;
    w(pool,port);w(pool+4,ROM+src);w(pool+8,dest);w(pool+12,ctrl);
    let srcAt,dstAt,ctlAt=-1,portAt=-1;
    if(id===2){
        ld(base,pool);ld(value,pool+4);srcAt=store(value,0);
        ld(value,pool+8);dstAt=store(value,4);ld(value,pool+12);
    }else if(id===3){
        ld(5,pool);move(base,5);ld(0,pool+8);move(2,0);dstAt=store(2,4);
        ld(0,pool+4);srcAt=store(0,0);ld(1,pool+12);move(value,1);
    }else if(id===4){
        imm(13,base,0,0x301);portAt=imm(4,base,base,0xd4);
        w(pool+4,ROM+src-4);ld(value,pool+4);imm(4,value,value,4);srcAt=store(value,0);
        ld(value,pool+8);dstAt=store(value,4);
        ctlAt=imm(13,value,0,0x321);imm(12,value,value,8);
    }else{
        w(pool,port+12);ld(base,pool);imm(2,base,base,12);
        w(pool+8,dest+16);ld(0,pool+8);imm(2,0,0,16);dstAt=store(0,4);
        ld(0,pool+4);srcAt=store(0,0);ctlAt=imm(13,value,0,0x102);imm(12,value,value,16);
    }
    const site=store(value,8);
    ld(12,pool+16);w(pool+16,dest+Number(thumb));w(p,0xe1a0e00f);w(p+4,0xe12fff1c);w(p+8,0xeafffffe);
    if(thumb){h(src,0x2600|marker);h(src+2,0x4770);}else{w(src,0xe3a06000|marker);w(src+4,0xe12fff1e);}
    const prove=x=>api.proveArmStartupBanks(x).filter(p=>p.dma);
    const plan=prove(b);
    assert.equal(plan.length,1);assert.equal(plan[0].argumentsFrom,"arm-str-slice");assert.equal(plan[0].site,ROM+site);
    assert.deepEqual(plan[0].entryPoints,[dest+Number(thumb)]);
    const invalidPort=portAt<0?[pool,port-12]:[portAt,b.readUInt32LE(portAt)+4],
        invalidControl=ctlAt<0?[pool+12,ctrl|0x10000000]:[ctlAt,b.readUInt32LE(ctlAt)&~0xfff|0x309];
    for(const [slot,word] of [invalidPort,[pool+8,0x03007ff4],invalidControl,
        [dstAt,b.readUInt32LE(dstAt)&~4],[srcAt,b.readUInt32LE(srcAt)&0x0fffffff],[pool+16,0x02000000]]){
        const bad=Buffer.from(b);bad.writeUInt32LE(word>>>0,slot);assert.equal(prove(bad).length,0);
    }
    fs.writeFileSync(out+"/stm-"+id+".gba",b);
    fs.writeFileSync(out+"/stm-"+id+".expect",[dest,marker,thumb?4:8,base,port,ctrl&65535,ROM+src,
        0,0,value,1].join(" ")+"\n");
}
console.log("PASS four ARM separate-store DMA3 producers and 24 refusing mutations");

for(const thumb of [false,true]){
    const id=thumb?7:6,code=Buffer.alloc(0xc00),put=(p,v)=>code.writeUInt32LE(v>>>0,p),
        start=0x300,src=0xa00,pool=0x380,dest=thumb?0x03002000:0x02002000,
        count=thumb?16:8,control=thumb?0x8000:0x8400,port=0x040000d4,marker=0x7f+Number(thumb);
    let at=start;
    const emit=v=>{const p=at;put(p,v);at+=4;return p;};
    const load=(r,ptr)=>emit(0xe59f0000|r<<12|(ptr-at-8));
    put(0,0xea000000|(start-8)/4);code[0xb2]=0x96;
    [port,ROM+src,dest,0xdead0000|count,0xabcd0000|control,dest+Number(thumb)]
        .forEach((v,i)=>put(pool+4*i,v));
    load(4,pool);
    const source=()=>{load(2,pool+4);return emit(0xe5842000);};
    const destination=()=>{load(2,pool+8);return emit(0xe5842004);};
    const setCount=()=>{load(2,pool+12);return emit(0xe1c420b8);};
    let srcStore,countStore,dstStore;
    if(!thumb){srcStore=source();dstStore=destination();countStore=setCount();}
    else{countStore=setCount();dstStore=destination();srcStore=source();}
    load(2,pool+16);
    const site=emit(0xe1c420ba);
    load(12,pool+20);emit(0xe1a0e00f);emit(0xe12fff1c);emit(0xeafffffe);
    if(thumb){code.writeUInt16LE(0x2600|marker,src);code.writeUInt16LE(0x4770,src+2);}
    else{put(src,0xe3a06000|marker);put(src+4,0xe12fff1e);}
    const prove=b=>api.proveArmStartupBanks(b).filter(p=>p.dma),plans=prove(code);
    assert.equal(plans.length,1);
    assert.equal(plans[0].argumentsFrom,"arm-strh-slice");assert.equal(plans[0].site,ROM+site);
    assert.equal(plans[0].bytes,32);assert.equal(plans[0].control,(control<<16|count)>>>0);
    assert.deepEqual(plans[0].entryPoints,[dest+Number(thumb)]);
    for(const [slot,v] of [[pool,port-12],[pool+8,0x03007ff4],[pool+12,0],[pool+16,control|0x1000],
        [countStore,0xe5842008],[site,0xe1a00000],[srcStore,0x05842000],[dstStore,0xe5842000],
        [pool+20,0x02003000]]){
        const bad=Buffer.from(code);bad.writeUInt32LE(v>>>0,slot);assert.equal(prove(bad).length,0);
    }
    fs.writeFileSync(out+"/stm-"+id+".gba",code);
    fs.writeFileSync(out+"/stm-"+id+".expect",[dest,marker,thumb?4:8,4,port,count,ROM+src,0,0,2,2].join(" ")+"\n");
}
console.log("PASS two ARM STRH DMA3 count/control producers and 18 refusing mutations");

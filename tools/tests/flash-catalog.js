"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../flash-catalog");
const dir=process.argv[2],BASE=0x08000000,RAM=0x03000000;
for(const [id,p,table,count] of [[0,0x360,0x684,2],[1,0x3a0,0x740,4]]){
    const b=Buffer.alloc(0xd00),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const ops=(p,v)=>v.forEach((n,i)=>h(p+2*i,n));
    const bl=(a,to)=>{const x=to-a-4;h(a,0xf000|((x>>12)&2047));h(a+2,0xf800|((x>>1)&2047));};
    const lit=(p,reg,l,v)=>{h(p,0x4800|(reg<<8)|((l-((p+4)&~3))/4));w(l,v);};
    const selector=p+22,start=p-6,ram=RAM+0x400+id*0x200,request=ram+0x40,out=ram+0x50;
    const slots=Array.from({length:7},(_,i)=>ram+4*i);
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f0000);w(0x204,0xe12fff10);w(0x208,BASE+0x221);
    lit(0x220,0,0x284,request);h(0x222,0x6800);bl(0x224,start);
    lit(0x228,1,0x288,out);h(0x22a,0x6008);lit(0x22c,0,0x28c,slots[6]);
    ops(0x22e,[0x6800,0x6802,0x604a,0x7a03,0x608b,0x8a04,0x60cc]);
    lit(0x23c,3,0x290,slots[0]);h(0x23e,0x681b);bl(0x240,0x24a);h(0x244,0xe7fe);h(0x24a,0x4718);
    ops(start,[0xb510,0x0400,0x0c03,0,0x2401,0xe007]);h(selector-2,0x3204);
    lit(p,2,p+0x78,BASE+table);
    ops(selector,[0x6811,0x1c08,0x302c,0x7800,0x2800,0xd003,0x8d88,0x4283,0xd1f5,0x2400]);
    for(let j=0;j<7;j++){
        const d=selector+20+8*j;
        lit(d,1,p+0x7c+4*j,slots[j]);ops(d+2,[0x6810,j===6?0x3018:0x6800|(j<<6),0x6008]);
    }
    ops(selector+76,[0x1c20,0xbc10,0xbc02,0x4708]);
    const timer=0x540+id*0x40;
    lit(timer,1,timer+0x68,slots[5]);
    for(const [off,op] of [[2,0x0042],[4,0x1812],[6,0x0052],[8,0x6808],[10,0x1812],
        [64,0x8810],[66,0x8008],[68,0x3202],[70,0x8810],[72,0x8020],[80,0x8850],[82,0x8060]])h(timer+off,op);
    const rows=[];
    for(let i=0;i<count;i++){
        const desc=0x800+i*0x80+id*0x20,timing=desc-24,handler=0x500+i*8;
        const ident=i===count-1?0:0x1380+i+id,shift=11+i,sec=1<<shift,size=i%2?0x10000:0x20000;
        const retry=3-i,marker=0x64+i;
        for(let j=0;j<4;j++){h(timing+6*j,12+j+id);h(timing+6*j+2,0xff80-j);h(timing+6*j+4,0xa0+i);}
        ops(handler,[0xb401,0x2700|marker,0xbc01,0x4770]);
        w(table+i*4,BASE+desc);
        for(let j=0;j<5;j++)w(desc+4*j,BASE+handler+1);
        [BASE+timing,size,sec,shift|((size/sec)<<16),0,0x10000|retry,ident].forEach((n,j)=>w(desc+20+4*j,n));
        rows.push({ident,desc,timing,handler,shift,retry,size,marker,irq:0xa0+i});
    }
    const plan=api.prepare(b);
    assert.equal(plan.plans.length,1);assert.equal(plan.plans[0].rows.length,count);
    assert.equal(plan.sites.size,6);
    for(const mutate of [
        x=>x.writeUInt32LE(BASE+rows[0].desc,table+4),x=>x.writeUInt32LE(BASE+table,table),
        x=>x.writeUInt32LE(BASE+rows[0].handler,rows[0].desc),
        x=>x.writeUInt32LE(0x4000000,rows[0].desc+20),x=>x.writeUInt32LE(0xffff,rows[0].desc+24),
        x=>x.writeUInt16LE(17,rows[0].desc+32),x=>x.writeUInt16LE(0x20,rows[0].desc+40),
        x=>x.writeUInt32LE(0xef00,rows[0].desc+44),x=>x.writeUInt16LE(0,rows[0].timing),
        x=>x.writeUInt32LE(slots[0],p+0x80),x=>x.writeUInt16LE(0xd1f3,selector+16)]){
        const x=Buffer.from(b);mutate(x);assert.equal(api.prepare(x).plans.length,0);
    }
    fs.writeFileSync(`${dir}/flash-catalog-${id}.gba`,b);
    const fields=rows.flatMap(x=>[x.ident,BASE+x.desc,BASE+x.timing,BASE+x.handler+1,x.shift,x.retry,x.size,x.marker,x.irq]);
    fs.writeFileSync(`${dir}/flash-catalog-${id}.expect`,[request,out,BASE+table,...slots,...fields].join(" ")+"\n");
}
console.log("PASS two distinct Flash catalogs, two amount variants and 22 rejecting mutations");

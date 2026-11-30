"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),{inspect}=require("../local-thumb-dispatch");
const dir=process.argv[2],ROM=0x08000000;
for(const [id,entry,n,base,ri,rv,rs,holding] of [
    [0,0x240,4,0x03003400,4,0,5,3],[1,0x280,6,0x02018000,6,3,5,4]]){
    const b=Buffer.alloc(0x900),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const lit=(p,r,a,v)=>{h(p,0x4800|(r<<8)|((a-((p+4)&~3))/4));w(a,v);};
    const a=entry,cmp=a+18,p=cmp+10,next=p+4,slot=(next+3)&~3,pool=slot+4,table=pool+4,
        cases=table+4*n,fallback=cases+4*n,selector=0,reg=1,tmp=2;
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,ROM+entry+1);
    lit(a,reg,slot,base);
    h(a+2,0x0080|(ri<<3)|tmp);h(a+4,0x1800|(reg<<6)|(tmp<<3)|rv);h(a+6,0x7800|(rv<<3)|rv);
    h(a+8,0x07c0|(rv<<3)|rv);h(a+10,0x1c00|(reg<<3)|holding);
    h(a+12,0x2800|(rv<<8));h(a+14,0xd000|((fallback-a-18)/2));
    h(a+16,0x1e40|(rs<<3)|selector);
    h(cmp,0x2800|(selector<<8)|(n-1));h(cmp+2,0xd800|((fallback-cmp-6)/2));
    h(p-6,0x0080);lit(p-4,1,pool,ROM+table);h(p-2,0x1840);h(p,0x6800);h(p+2,0x4687);
    const targets=[];
    for(let i=0;i<n;i++){const target=cases+i*4;targets.push(ROM+target);w(table+4*i,ROM+target);h(target,0x2744+i);h(target+2,0xe7fe);}
    h(fallback,0x277f);h(fallback+2,0xe7fe);
    assert.deepEqual(inspect(b,p),{rd:0,table:ROM+table,targets,fallback:ROM+fallback});
    for(const m of [
        x=>x.writeUInt16LE(0x0902,a+2),x=>x.writeUInt16LE(0x7820,a+6),
        x=>x.writeUInt16LE(0x1808,a+10),x=>x.writeUInt16LE(0xd000,a+14),
        x=>x.writeUInt16LE(0x1ca8,a+16),x=>x.writeUInt32LE(0x04000400,slot),
        x=>x.writeUInt32LE(ROM+cases+1,table),x=>x.writeUInt32LE(ROM+pool,table+4)
    ]){const bad=Buffer.from(b);m(bad);assert.equal(inspect(bad,p),null);}
    fs.writeFileSync(`${dir}/status-pool-${id}.gba`,b);
    fs.writeFileSync(`${dir}/status-pool-${id}.expect`,[base,ri,rs,n,ROM+cases,ROM+fallback].join(" ")+"\n");
}
console.log("PASS two bound indexed status prefixes and 16 rejecting mutations");

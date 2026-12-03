"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),{inspect}=require("../local-thumb-dispatch");
const dir=process.argv[2],ROM=0x08000000;
for(const [id,entry,n,base,index,baseReg,row,zero,selector] of [
    [0,0x234,4,0x03002800,4,1,5,1,2],[1,0x286,7,0x02008100,2,3,6,4,1]]){
    const b=Buffer.alloc(0x900),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const lit=(p,r,a,v)=>{h(p,0x4800|(r<<8)|((a-((p+4)&~3))/4));w(a,v);};
    const cmp=entry+8,p=cmp+10,next=p+4,slot=(next+3)&~3,pool=slot+4,table=pool+4,
        cases=table+4*n,fallback=cases+4*n,tmp=selector===1?0:1;
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,ROM+entry+1);
    lit(entry,baseReg,slot,base);
    h(entry+2,0x1800|(baseReg<<6)|(index<<3)|row);
    h(entry+4,0x2000|(zero<<8));h(entry+6,0x5e00|(zero<<6)|(row<<3)|selector);
    h(cmp,0x2800|(selector<<8)|(n-1));h(cmp+2,0xd800|((fallback-cmp-6)/2));
    h(p-6,0x0080|(selector<<3)|selector);lit(p-4,tmp,pool,ROM+table);
    h(p-2,0x1800|(tmp<<6)|(selector<<3)|selector);
    h(p,0x6800|(selector<<3)|selector);h(p+2,0x4687|(selector<<3));
    const targets=[];
    for(let i=0;i<n;i++){const t=cases+i*4;targets.push(ROM+t);w(table+4*i,ROM+t);h(t,0x2744+i);h(t+2,0xe7fe);}
    h(fallback,0x277f);h(fallback+2,0xe7fe);
    assert.deepEqual(inspect(b,p),{rd:selector,table:ROM+table,targets,fallback:ROM+fallback,
        unprovedTransferEntry:true,effectiveReadOnMiss:true});
    for(const edit of [
        x=>x.writeUInt16LE((0x2000|(zero<<8)|1),entry+4),
        x=>x.writeUInt16LE(0x3000|(zero<<8),entry+4),
        x=>x.writeUInt16LE(0x5600|(zero<<6)|(row<<3)|selector,entry+6),
        x=>x.writeUInt16LE(0x5e00|(zero<<6)|(zero<<3)|selector,entry+6),
        x=>x.writeUInt16LE(0xdd00|((fallback-cmp-6)/2),cmp+2),
        x=>x.writeUInt32LE(0x04000000,slot),
        x=>x.writeUInt32LE(base+1,slot),
        x=>x.writeUInt32LE(targets[0]|1,table),
        x=>x.writeUInt32LE(ROM+pool,table+4)
    ]){const mutant=Buffer.from(b);edit(mutant);assert.equal(inspect(mutant,p),null);}
    fs.writeFileSync(`${dir}/signed-row-${id}.gba`,b);
    fs.writeFileSync(`${dir}/signed-row-${id}.expect`,[base,index,selector,n,ROM+cases,ROM+fallback,ROM+table].join(" ")+"\n");
}
console.log("PASS bounded signed-row Thumb switches and 18 strict negatives");

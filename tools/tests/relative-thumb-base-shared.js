"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),d=process.argv[2],
    {inspect}=require("../local-thumb-dispatch"),ROM=0x08000000;
for(const [scale,rd,base,selector,entry] of [[0,0,1,3,0x240],[1,5,6,2,0x352]]){
    const b=Buffer.alloc(0x1400),p=entry+8,table=(p+11)&~3,fallback=table+0x20,
        first=table+0x30,end=first+0x20,kind=scale?0x5a00:0x5c00;
    const h=(q,x)=>b.writeUInt16LE(x,q),w=(q,x)=>b.writeUInt32LE(x>>>0,q),
        branch=(q,t)=>h(q,0xe000|((t-q-4)>>1&2047));
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59fc000);w(0x204,0xe12fff1c);w(0x208,(ROM+entry)|1);
    h(entry,0x2800|selector<<8|2);
    h(entry+2,0xd800|((fallback-entry-6)>>1));
    h(entry+4,scale<<6|selector<<3|rd);
    h(entry+6,0xa000|base<<8|((table-((p+2)&~3))>>2));
    h(p,kind|rd<<6|base<<3|rd);
    h(p+2,0x0040|rd<<3|rd);h(p+4,0x1800|base<<6|rd<<3|rd);h(p+6,0x4687|rd<<3);
    // Multiple selectors legally converge on one case.
    const cases=[first,first,first+4],offsets=cases.map(t=>(t-table)/2);
    offsets.forEach((v,j)=>{if(scale)h(table+2*j,v);else b[table+j]=v;});
    h(first,0x2762);branch(first+2,end);
    h(first+4,0x2763);branch(first+6,end);
    h(fallback,0x2778);branch(fallback+2,end);h(end,0xe7fe);
    const proof=inspect(b,p);
    assert.deepEqual(proof.targets,cases.map(t=>ROM+t));
    assert.deepEqual(proof.values,offsets);
    fs.writeFileSync(d+"/relative-"+scale+".gba",b);
    fs.writeFileSync(d+"/relative-"+scale+".expect",[rd,base,selector,ROM+table,ROM+end,offsets[0],scale].join(" ")+"\n");
}

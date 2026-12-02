"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),out=process.argv[2],ROM=0x08000000,
    inspect=require("../local-thumb-dispatch").inspect;
for(const [id,head,start,count,rd,base,selector,table,ix=rd,direct=false,swap=false] of [
    [0,0x240,0x380,5,3,2,1,0xc20],[1,0x2b0,0x452,9,5,6,4,0xd74],
    [2,0x240,0x380,6,3,2,1,0xc20,6,true,true],
    [3,0x2b0,0x452,8,6,6,4,0xd74,5,false,false],
]){
    const b=Buffer.alloc(0x1200),p=start+(direct?8:10),pool=(start+0xe0)&~3,def=start+0x88,done=def+8;
    const h=(q,v)=>b.writeUInt16LE(v,q),w=(q,v)=>b.writeUInt32LE(v>>>0,q),
        j=(q,v)=>h(q,0xe000|(((v-q-4)>>1)&2047));
    w(0,0xea000000|((head-8)>>2));b[0xb2]=0x96;
    w(head,0xe59fc000);w(head+4,0xe12fff1c);w(head+8,(ROM+start)|1);
    h(start,0x2800|selector<<8|(count-1));
    if(direct)h(start+2,0xd800|(((def-start-6)>>1)&255));
    else{h(start+2,0xd900);j(start+4,def);}
    const lit=p-(swap?2:4),sc=p-(swap?4:2);
    h(lit,0x4800|base<<8|((pool-((lit+4)&~3))>>>2));w(pool,ROM+table);
    h(sc,0x0080|selector<<3|ix);h(p,0x5800|ix<<6|base<<3|rd);h(p+2,0x4687|rd<<3);
    const targets=Array.from({length:count},(_,i)=>ROM+start+16+4*i);
    targets.forEach((v,i)=>{w(table+4*i,v);h(v-ROM,0x2030+i);j(v-ROM+2,done);});
    h(def,0x2078);j(def+2,done);h(done,0xe7fe);
    const proof=inspect(b,p);
    assert.deepEqual(proof,{rd,...(ix===rd?{}:{indexReg:ix}),baseReg:base,table:ROM+table,targets,values:targets,scale:2,movOffset:2,fallback:ROM+def});
    for(const edit of [
        x=>x.writeUInt16LE(0x4700|rd<<3,p+2),x=>x.writeUInt16LE(0xdd00,start+2),
        x=>x.writeUInt32LE(targets[0]|1,table),x=>x.writeUInt32LE(ROM+p,table),
        x=>x.writeUInt32LE(ROM+def+4,table),x=>x.writeUInt16LE(0xffff,targets[0]-ROM),
        x=>x.writeUInt32LE(ROM+pool,pool),x=>x.writeUInt16LE(0x2800|selector<<8|64,start),
    ]){const m=Buffer.from(b);edit(m);assert.equal(inspect(m,p),null);}
    fs.writeFileSync(`${out}/indexed-absolute-${id}.gba`,b);
    fs.writeFileSync(`${out}/indexed-absolute-${id}.expect`,[selector,rd,base,count,ROM+table,ROM+done,ix].join(" ")+"\n");
    fs.writeFileSync(`${out}/indexed-absolute-${id}.profile.json`,JSON.stringify({seeds:[...targets,ROM+def].map(x=>x|1),relocations:[]}));
}
console.log("PASS bounded even MOV PC tables, alternate register layouts and 32 strict negatives");

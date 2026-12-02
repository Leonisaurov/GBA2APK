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
for(let i=0;i<3;i++){
    const b=Buffer.alloc(0x1800),d=0x80*i,owner=0x200+d,start=0x510+d,p=start+8,pool=start+0x128,
        def=p+(i===2?0x80:i?0xd6:14),exit=i===2?p+0x30:def+(i?0x180:0x20),table=0x1300+d,tail=def+0x350;
    const h=(q,v)=>b.writeUInt16LE(v,q),w=(q,v)=>b.writeUInt32LE(v,q);
    const seq=(a,...words)=>words.forEach((x,k)=>h(a+2*k,x));
    const j=(q,v)=>h(q,0xe000|(((v-q-4)>>1)&2047));
    if(i===2)seq(owner,0xb5f0,0x4b11,0x4657,0x4645,0x46de,0x464e,0x681a,0x4698,0x23a6,0xb5e0,0x4bbf,0x4cc0,0x667b,0x6823,0x5c9a,0x4643,0xb098);
    else if(i)seq(owner,0xb5f0,0x4b11,0x4657,0x4645,0x46de,0x464e,0x681a,0x4698,0x23a6,0xb5e0,0x011b,0x58d7,0x0004,0xb098);
    else seq(owner,0xb5f0,0x46de,0x4657,0x464e,0x4645,0xb5e0,0xb098);
    seq(start,0x2d03,0xd800|(((def-start-6)>>1)&255),
        0x4b00|((pool-((start+8)&~3))/4),0x00ad,0x595b,0x469f);
    w(pool,ROM+table);
    const targets=[def,p+4,tail,tail+12];targets.forEach((a,k)=>w(table+4*k,ROM+a));
    seq(p+4,0x2003);j(p+6,def);seq(def,0x2000);j(def+2,exit);
    seq(exit,0xb018,0xbcf0,0x46bb,0x46b2,0x46a9,0x46a0,0xbcf0,0xbc02,0x4708);
    seq(tail,0x2001);j(tail+2,def);
    seq(tail+12,0x2002);j(tail+14,exit);
    assert.deepEqual(inspect(b,p)?.targets,targets.map(x=>ROM+x));
    for(const mutate of [
        x=>x.writeUInt16LE(0x4700,tail+2),...(i===2?[x=>x.writeUInt16LE(0xbe00,owner+20),x=>x.writeUInt16LE(0x467b,owner+30)]:[]),x=>x.writeUInt16LE(0xb019,exit),
        x=>x.writeUInt16LE(0x46c0,owner+(i?4:2)),x=>x.writeUInt32LE(ROM+p+4,table),
        x=>x.writeUInt32LE(ROM+tail+1,table+8),x=>x.writeUInt32LE(ROM+pool,pool),
    ]){const m=Buffer.from(b);mutate(m);assert.equal(inspect(m,p),null);}
}
console.log("PASS reconverging late absolute cases with equivalent framed return and strict negatives");

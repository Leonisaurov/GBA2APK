"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),out=process.argv[2],ROM=0x08000000,
    inspect=require("../local-thumb-dispatch").inspect;
for(const [id,head,start,n,rd,base,src,ix,table,scaled] of [
    [0,0x240,0x380,7,3,3,1,1,0xc20,true],
    [1,0x2b0,0x452,9,5,5,4,6,0xd74,false],
]){
    const b=Buffer.alloc(0x1200),p=start+10,pool=(start+0xe0)&~3,def=start+0x88,done=def+8;
    const h=(q,v)=>b.writeUInt16LE(v,q),w=(q,v)=>b.writeUInt32LE(v>>>0,q),
        branch=(q,v)=>h(q,0xe000|(((v-q-4)>>1)&2047));
    w(0,0xea000000|((head-8)>>2));b[0xb2]=0x96;
    w(head,0xe59fc000);w(head+4,0xe12fff1c);w(head+8,(ROM+start)|1);
    h(start,0x0080|src<<3|ix);
    // Allow an unaligned inclusive maximum for the checked offset; reached indices are always multiples of four.
    h(start+2,0x2800|(scaled?ix:src)<<8|(scaled?4*(n-1)+3:n-1));
    h(start+4,0xd900);branch(start+6,def);
    h(start+8,0x4800|base<<8|((pool-((start+12)&~3))>>>2));
    w(pool,ROM+table);
    h(p,0x5800|ix<<6|base<<3|rd);h(p+2,0x4687|rd<<3);
    const targets=Array.from({length:n},(_,i)=>ROM+start+16+4*i);
    targets.forEach((v,i)=>{w(table+4*i,v);h(v-ROM,0x2030+i);branch(v-ROM+2,done);});
    h(def,0x2078);branch(def+2,done);h(done,0xe7fe);
    assert.deepEqual(inspect(b,p),{rd,indexReg:ix,baseReg:base,table:ROM+table,targets,values:targets,scale:2,movOffset:2,fallback:ROM+def,scaledBeforeBound:scaled?"shifted":"original"});
    for(const [k,edit] of [
        x=>x.writeUInt16LE(0x4700|rd<<3,p+2),x=>x.writeUInt16LE(0xd901,start+4),
        x=>x.writeUInt16LE(0x00c0|src<<3|ix,start),
        x=>x.writeUInt16LE(0x2800|((ix+1)&7)<<8|7,start+2),
        x=>x.writeUInt16LE(0x2800|(scaled?ix:src)<<8|255,start+2),
        x=>x.writeUInt32LE(targets[0]|1,table),x=>x.writeUInt32LE(ROM+p,table),
        x=>x.writeUInt32LE(ROM+pool,pool),x=>x.writeUInt32LE(ROM+table+2,pool),
        x=>x.writeUInt16LE(0xe7ff,start+6),x=>x.writeUInt32LE(ROM+pool,table),
    ].entries()){const m=Buffer.from(b);edit(m);assert.equal(inspect(m,p),null,"variant "+id+", mutation "+k);}
    fs.writeFileSync(`${out}/scaled-absolute-${id}.gba`,b);
    fs.writeFileSync(`${out}/scaled-absolute-${id}.expect`,[src,rd,base,n,ROM+table,ROM+done,ix,scaled?"shift":"original"].join(" ")+"\n");
    fs.writeFileSync(`${out}/scaled-absolute-${id}.profile.json`,JSON.stringify({seeds:[...targets,ROM+def].map(x=>x|1),relocations:[]}));
}
console.log("PASS two shifted-before-CMP Thumb absolute tables and 22 structural refusals");

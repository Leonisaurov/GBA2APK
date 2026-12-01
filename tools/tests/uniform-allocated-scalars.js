"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),ROM=0x08000000,out=process.argv[2],
    inspect=require("../bounded-scalar-fields").inlineAllocatedAscii;
for(const [id,entry,newFn,obj,src,dst,regs,source,bytes,tag,off,a,shift] of [
    [0,0x230,0x520,4,3,2,[0,1,5],0xb20,128,3,112,128,0],
    [1,0x2a2,0x548,7,4,5,[0,2,6],0xb50,400,17,304,100,2],
]){
    const b=fs.readFileSync(out+"/inline-ascii-"+id+".gba"),p=entry+0x88,tail=p+8,refs=(entry+0xd0)&~3,
        alias=entry+12,preserver=0xa20+id*0x18,mask=regs.reduce((x,r)=>x|1<<r,0);
    const h=(q,v)=>b.writeUInt16LE(v,q),w=(q,v)=>b.writeUInt32LE(v>>>0,q),seq=(q,...v)=>v.forEach((n,i)=>h(q+2*i,n));
    const bl=(q,t)=>{const d=(t-q-4)>>1;seq(q,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    const jump=(q,t)=>h(q,0xe000|(((t-q-4)>>1)&2047));
    const lit=(q,r,p,v)=>{h(q,0x4800|(r<<8)|((p-((q+4)&~3))>>2));w(p,v);};
    // A real verified allocator from the synthetic inline-ASCII fixture,
    // two size producers, and a nontrivial body with a skipped pool.
    seq(entry,0x2000|a,shift<<6);
    bl(entry+4,newFn);seq(entry+8,0x0001,0x1c02,obj);
    bl(alias+2,preserver);h(preserver,0x4770);
    jump(alias+6,p-8);
    h(alias+8,0xffff);h(alias+10,0xffff);
    h(p-8,(obj<<3)|dst);lit(p-6,src,refs,ROM+source);
    const low=Math.floor(off/2),high=off-low;
    seq(p-4,0x3000|(dst<<8)|low,0x3000|(dst<<8)|high,0xc800|(src<<8)|mask,
        0xc000|(dst<<8)|mask,0x6800|(src<<3)|src,0x6000|(dst<<3)|src,0xe7fe);
    for(let q=0;q<16;q+=4)w(source+q,tag);
    const proof=inspect(b);
    assert.deepEqual(proof.uniformPlans,[{site:ROM+p,source:ROM+source,value:tag,offset:off,size:bytes}]);
    assert.equal(proof.uniformSites.size,2);
    for(const mutate of [
        x=>x.writeUInt16LE(0x2040,entry), // smaller allocation
        x=>x.writeUInt16LE(0x1c45,alias),
        x=>x.writeUInt16LE(0x2400,preserver),
        x=>x.writeUInt16LE(0xd000,alias+6),  // no longer a proved forward branch
        x=>x.writeUInt16LE(0xe7fe,alias+6),
        x=>x.writeUInt16LE(0x46c0,newFn+40),
        x=>x.writeUInt16LE(x.readUInt16LE(p+2)^4,p+2),
        x=>x.writeUInt16LE(x.readUInt16LE(p+6)^1,p+6),
        x=>x.writeUInt32LE(0x100,source+4),
        x=>x.writeUInt32LE(tag+1,source+12),
    ]){const x=Buffer.from(b);mutate(x);assert.equal(inspect(x).uniformPlans.length,0);}
    const chunk=id?0x0200a204:0x02008000,object=(chunk+11)&~7;
    const save=(label,reject)=>{
        fs.writeFileSync(`${out}/uniform-scalar-${label}.gba`,b);
        fs.writeFileSync(`${out}/uniform-scalar-${label}.expect`,[object,obj,src,dst,off,bytes,tag,ROM+source,ROM+p-8,ROM+tail,reject].join(" ")+"\n");
    };
    save(id,0);if(!id){w(source+12,tag+1);save("reject",1);}
}
console.log("PASS two allocated repeated-scalar layouts and 20 independent negative mutations");

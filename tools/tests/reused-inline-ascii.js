"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),ROM=0x08000000,out=process.argv[2],
    inspect=require("../bounded-scalar-fields").inlineAllocatedAscii;
for(const [id,e,heap,fill,chunk,size,off,obj,kept,sizeReg,src,text] of [
    [0,0x230,0x520,0x8a0,0x02008000,96,80,4,6,7,0,"FLAG_END"],
    [1,0x2a2,0x548,0x8d0,0x0200a204,120,108,7,5,6,1,"WORD_321"],
]){
    const b=fs.readFileSync(out+"/inline-ascii-"+id+".gba"),s=e+2,p=s+40,dst=3,temp=2,stop=p+8,
        refs=(e+0x90)&~3,literal=0xb20+id*0x30,mask=(src===0?2:1)|(1<<temp);
    const h=(a,v)=>b.writeUInt16LE(v,a),w=(a,v)=>b.writeUInt32LE(v>>>0,a),seq=(a,...v)=>v.forEach((n,i)=>h(a+2*i,n));
    const bl=(a,t)=>{const d=(t-a-4)>>1;seq(a,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    const lit=(a,r,q,v)=>{h(a,0x4800|(r<<8)|((q-((a+4)&~3))>>2));w(q,v);};
    lit(e,sizeReg,refs,size);
    seq(s,(sizeReg<<3),0,0,obj,(sizeReg<<3)|2,0x2100,0,0,0,0x2210,0x2100,0x1800|(dst<<6)|(obj<<3),0,0);
    bl(s+2,heap);bl(s+12,fill);bl(s+24,fill);lit(s+16,dst,refs+4,48);
    lit(p-12,kept,refs+8,ROM+literal);h(p-10,(kept<<3)|src);
    lit(p-8,dst,refs+12,32);h(p-6,0x4680|(dst<<3)|1);lit(p-4,dst,refs+16,off);
    seq(p-2,0x1800|(dst<<6)|(obj<<3)|dst,0xc800|(src<<8)|mask,0xc000|(dst<<8)|mask,
        0x7800|(src<<3)|temp,0x7000|(dst<<3)|temp,0xe7fe);
    b.write(text,literal);b[literal+8]=0;b[literal+9]=0xa7;
    const proof=inspect(b);
    assert.deepEqual(proof.plans,[{source:ROM+literal,site:ROM+p,offset:off,size}]);assert.equal(proof.sites.size,2);
    for(const edit of [
        x=>x.writeUInt16LE(0x46c0,heap+40),x=>x.writeUInt16LE(0x2200,s+18),
        x=>x.writeUInt16LE(0x2101,s+20),x=>x.writeUInt16LE(0x2101,s+10),x=>x.writeUInt16LE(0x4698,p-6),
        x=>x.writeUInt32LE(size,refs+12),x=>x.writeUInt32LE(size-8,refs+16),
        x=>x.writeUInt8(0x79,literal+8),x=>x.writeUInt8(0x10,literal+2),
        x=>x.writeUInt16LE(0x7000|(dst<<3)|src,p+6),x=>x.writeUInt32LE(size-4,refs+4),
    ]){const x=Buffer.from(b);edit(x);assert.equal(inspect(x).plans.length,0);}
    const object=(chunk+11)&~7;
    const save=(name,reject)=>{
        fs.writeFileSync(`${out}/reused-ascii-${name}.gba`,b);
        fs.writeFileSync(`${out}/reused-ascii-${name}.expect`,[
            object,obj,kept,src,dst,temp,size,off,ROM+literal,ROM+stop,text,reject,
        ].join(" ")+"\n");
    };
    save(id,0);if(!id){b[literal+8]=0x41;save("reject",1);}
}
console.log("PASS two independently relocated source-preserving ASCII copies and 22 malformed variants");

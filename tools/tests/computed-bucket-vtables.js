"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),dir=process.argv[2],
    prove=require("../thumb-callback-catalog").objectMethods,ROM=0x08000000;
for(const [id,start,base,methods,ram,heads,bucket,t,n,h,l,prev,data] of [
    [0,0x242,0x420,0x768,0x02000500,0x02001800,48,1,4,2,0,3,6],
    [1,0x2b0,0x4aa,0x818,0x03000aa0,0x03002500,88,5,6,0,2,7,4]
]){
    const b=Buffer.alloc(0xa00),w=(p,v)=>b.writeUInt32LE(v>>>0,p),half=(p,v)=>b.writeUInt16LE(v,p),
        pool=0x384,p=start+6,rx=p+16,thunk=0x3e0;
    const op=(p,seq)=>seq.forEach((v,i)=>half(p+2*i,v));
    const lit=(p,r,q)=>half(p,0x4800|r<<8|(q-((p+4)&~3))/4);
    const call=(p,t)=>{const d=t-p-4;op(p,[0xf000|(d>>12&2047),0xf800|(d>>1&2047)]);};
    w(0,0xea00007e);b[0xb2]=0x96;w(0x200,0xe59fc000);w(0x204,0xe12fff1c);w(0x208,ROM+start+1);
    lit(start,n,pool);w(pool,ram);
    op(start+2,[0x2068|data<<8,0x2000|prev<<8]);
    lit(p,t,pool+4);w(pool+4,ROM+methods);
    lit(p+2,h,pool+8);w(pool+8,heads);
    op(p+4,[h<<3|l,0x3000|l<<8|bucket,0x6000|n<<3|prev,0x6040|n<<3|l,0x6080|n<<3|data,0x60c0|n<<3|t]);
    op(rx,[0x6880|n<<3,0x68c1|n<<3,0x6949]);
    call(rx+6,thunk);half(thunk,0x4708);op(rx+10,[0x0007,0xe7fe]);
    half(base,0x4770);w(methods,ROM+base+1);w(methods+4,8);w(methods+8,4);
    for(let i=1;i<=3;i++){
        const addr=base+0x20*i;
        op(addr,[0x2000|i+0x45+id,0x4770]);w(methods+8+4*i,ROM+addr+1);
    }
    const r=prove(b);assert.deepEqual(r.tables.get(ROM+methods),[1,2,3].map(i=>ROM+base+0x20*i+1));
    assert.deepEqual([...r.sites.get(ROM+rx+4).targets],[ROM+base+0x61]);
    for(const mutate of [
        x=>x.writeUInt32LE(0x06000000,pool+8),
        x=>x.writeUInt16LE(0x3003|l<<8,p+6),
        x=>x.writeUInt16LE(0x6040|(n^1)<<3|l,p+10),
        x=>x.writeUInt16LE(0x6040|n<<3|data,p+12),
        x=>x.writeUInt32LE(6,methods+8),
        x=>x.writeUInt16LE(0x4710,thunk)
    ]){
        const altered=Buffer.from(b);mutate(altered);
        assert.equal(prove(altered).sites.has(ROM+rx+4),false);
    }
    fs.writeFileSync(dir+"/bucket-vtable-"+id+".gba",b);
    fs.writeFileSync(dir+"/bucket-vtable-"+id+".expected",[ram,heads+bucket,ROM+methods,0x48+id].join(" ")+"\n");
}
console.log("PASS two computed interrupt bucket layouts and 12 rejected incoherent variants");

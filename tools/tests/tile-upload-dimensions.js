"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),dir=process.argv[2],
    check=require("../bounded-scalar-fields").tileUploadDimensions,ROM=0x08000000;
for(const [id,entry,table,len,shape,dim,tab,n,depth,size,page,addr,vreg,obj,slot] of [
    [0,0x248,0x700,4,5,1,2,1,0,2,4,0,1,6,5],
    [1,0x2b6,0x820,8,2,0,3,5,1,2,7,4,6,4,9]
]){
    const b=Buffer.alloc(0xa00),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p),
        ops=(p,v)=>v.forEach((n,i)=>h(p+2*i,n)),pool=0x520,ram=0x02002700,p=entry+28;
    const lit=(p,r,q)=>h(p,0x4800|r<<8|(q-((p+4)&~3))/4);
    w(0,0xea00007e);b[0xb2]=0x96;w(0x200,0xe59fc000);w(0x204,0xe12fff1c);w(0x208,ROM+entry+1);
    lit(entry,obj,pool);w(pool,ram);w(pool+4,ROM+table);
    ops(entry+2,[0x2000|page<<8|id+2,0x2003|vreg<<8,0x0640|vreg<<3|vreg,0x9000|vreg<<8|slot,
        0x8a00|obj<<3|shape,0x46c0,0x2802|shape<<8,0xd303,0x2006|depth<<8,0xe002,
        0x46c0,0x46c0,0x2005|depth<<8]);
    h(p,0x0080|shape<<3|dim);lit(p+2,tab,pool+4);
    ops(p+4,[0x5800|dim<<6|tab<<3|n,0x4080|depth<<3|n,0x0040|n<<3|size,
        0x02c0|page<<3|addr,0x9800|vreg<<8|slot,0x4300|vreg<<3|addr,0xe7fe]);
    for(let i=0;i<len;i++)w(table+4*i,i&1?64:32);
    w(table+4*len,0x123456);
    const r=check(b);assert.equal(r.count,1);assert.deepEqual([...r.sites.keys()],[ROM+p+4]);
    for(const change of [
        x=>x.writeUInt16LE(0x2005|depth<<8,p-10),
        x=>x.writeUInt16LE(0x2002|vreg<<8,entry+4),
        x=>x.writeUInt16LE(0x46c0,p+14),
        x=>x.writeUInt32LE(48,table+4),
        x=>x.writeUInt32LE(64,table+4*len)
    ]){
        const altered=Buffer.from(b);change(altered);assert.equal(check(altered).count,0);
    }
    fs.writeFileSync(dir+"/tile-upload-"+id+".gba",b);
    fs.writeFileSync(dir+"/tile-upload-"+id+".expected",
        [ram+16,ROM+table,len,size,addr,0x06000000|((id+2)<<11)].join(" ")+"\n");
}
console.log("PASS two bounded tile-upload size rows and 10 incompatible layouts rejected");

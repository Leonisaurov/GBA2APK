"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),dir=process.argv[2],
    parser=require("../bounded-scalar-fields").stringPointerCopies,ROM=0x08000000;
for(const [id,main,source,stringStart,src,dst,scratch,regs,n,stack] of [
    [0,0x232,0x424,0x540,3,2,4,[0,1,5],3,88],
    [1,0x2ac,0x540,0x724,6,0,2,[1,3,4,7],2,136],
]){
    const b=Buffer.alloc(0xa00),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p),
        pool=0x3e0,copy=main+4,mask=regs.reduce((a,r)=>a|(1<<r),0);
    w(0,0xea00007e);b[0xb2]=0x96;w(0x200,0xe59fc000);w(0x204,0xe12fff1c);w(0x208,ROM+main+1);
    h(main,0xa800|scratch<<8|stack/4);h(main+2,scratch<<3|dst);
    h(copy,0x4800|src<<8|(pool-((copy+4)&~3))/4);w(pool,ROM+source);
    for(let i=0;i<n;i++){h(copy+2+i*4,0xc800|src<<8|mask);h(copy+4+i*4,0xc000|dst<<8|mask);}
    const end=copy+2+n*4;
    h(end,0x6800|src<<3|src);h(end+2,0x6000|dst<<3|src);h(end+4,0xe7fe);
    const count=n*regs.length+1,pointers=[];
    for(let i=0;i<count;i++){
        const str=stringStart+i*16;
        b.write("Label "+id+"/"+i,str,"ascii");w(source+4*i,ROM+str);pointers.push(ROM+str);
    }
    const proof=parser(b);
    assert.equal(proof.plans.length,1);assert.equal(proof.sites.size,n+1);
    assert.deepEqual(proof.plans[0].strings.map(s=>s.address),pointers);
    for(const mutate of [
        x=>x.writeUInt16LE(0x2000,main),x=>x.writeUInt16LE(0xc100|mask,copy+4),
        x=>x.writeUInt32LE(0x02004000,source+4),x=>x.fill(255,stringStart+16,stringStart+24),
        x=>x.writeUInt32LE(ROM+source,source+8)
    ]){
        const bad=Buffer.from(b);mutate(bad);
        assert.equal(parser(bad).plans.length,0);
    }
    fs.writeFileSync(dir+"/string-table-"+id+".gba",b);
    fs.writeFileSync(dir+"/string-table-"+id+".expected",[stack+0x03007f00,src,id,...pointers].join(" ")+"\n");
}
console.log("PASS two bounded unrolled string-reference catalogs and ten rejecting mutations");

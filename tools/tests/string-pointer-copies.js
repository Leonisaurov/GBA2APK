"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),dir=process.argv[2],
    parser=require("../bounded-scalar-fields").stringPointerCopies,ROM=0x08000000;
for(const [id,main,source,stringStart,src,dst,scratch,regs,n,stack] of [
    [0,0x232,0x424,0x540,3,2,4,[0,1,5],3,88],
    [1,0x2ac,0x540,0x724,6,0,2,[1,3,4,7],2,136],
]){
    const b=Buffer.alloc(0xa00),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p),
        pool=0x3e0,copy=main+(id?6:4),mask=regs.reduce((a,r)=>a|(1<<r),0);
    w(0,0xea00007e);b[0xb2]=0x96;w(0x200,0xe59fc000);w(0x204,0xe12fff1c);w(0x208,ROM+main+1);
    const move=(d,s)=>0x4600|(d&8)<<4|s<<3|(d&7);
    const call=(p,t)=>{const d=t-p-4;h(p,0xf000|(d>>12&2047));h(p+2,0xf800|(d>>1&2047));};
    h(main,0xa800|scratch<<8|stack/4);
    const load=id?main+4:copy;
    h(load,0x4800|src<<8|(pool-((load+4)&~3))/4);w(pool,ROM+source-(id?36:0));
    if(id){
        const helper=0x366;
        h(main+2,move(9,scratch));h(main+6,move(11,src));call(main+8,helper);
        h(helper,0x2020);h(helper+2,0x2119);h(helper+4,0x4770);
        h(main+12,move(dst,9));h(main+14,move(src,11));h(main+16,0x3000|src<<8|36);
        b.fill(0x91,source-36,source);
    }else h(main+2,scratch<<3|dst);
    const first=id?main+18:copy+2;
    for(let i=0;i<n;i++){h(first+i*4,0xc800|src<<8|mask);h(first+2+i*4,0xc000|dst<<8|mask);}
    const end=first+n*4;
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
        x=>x.writeUInt16LE(0x2000,main),x=>x.writeUInt16LE(0xc100|mask,first+2),
        x=>x.writeUInt32LE(0x02004000,source+4),x=>x.fill(255,stringStart+16,stringStart+24),
        x=>x.writeUInt32LE(ROM+source,source+8)
    ]){
        const bad=Buffer.from(b);mutate(bad);
        assert.equal(parser(bad).plans.length,0);
    }
    if(id){
        const mismatchedAlias=Buffer.from(b);mismatchedAlias.writeUInt16LE(move(dst,10),main+12);
        assert.equal(parser(mismatchedAlias).plans.length,0);
        const wrongOffset=Buffer.from(b);wrongOffset.writeUInt16LE(0x3020|src<<8,main+16);
        assert.equal(parser(wrongOffset).plans.length,0);
    }
    fs.writeFileSync(dir+"/string-table-"+id+".gba",b);
    fs.writeFileSync(dir+"/string-table-"+id+".expected",[stack+0x03007f00,src,id,id?ROM+source-4:0,...pointers].join(" ")+"\n");
}
console.log("PASS two bounded unrolled string-reference catalogs (one across a call) and twelve rejecting mutations");

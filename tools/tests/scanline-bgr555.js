"use strict";
const assert=require("node:assert/strict"), prep=require("../bgr555-partial-palette").partialBgr555;
const copy=require("../bounded-scalar-fields").armReferenceCopyBody();
const ROM=0x08000000;
for(const [p,c,src,v,bank,arm,dst] of [
    [0x310,0x780,0xd20,0x580,0x1100,0x03002000,0x03003e70],
    [0x5b2,0x2d2,0x1100,0x8a0,0x1380,0x03001450,0x03005810]
]){
    const b=Buffer.alloc(0x1800),h=(q,n)=>b.writeUInt16LE(n,q),w=(q,n)=>b.writeUInt32LE(n>>>0,q);
    const seq=(q,ops)=>ops.forEach((n,i)=>h(q+2*i,n));
    const lit=(q,r,k,n)=>{const d=(k-((q+4)&~3))>>>2;assert(d<=255);h(q,0x4800|r<<8|d);w(k,n);};
    const bl=(q,to)=>{const d=(to-q-4)>>1;seq(q,[0xf000|((d>>11)&2047),0xf800|(d&2047)]);};
    const pool=(p+0x84)&~3, cp=(c+0x28)&~3;
    seq(p-12,[0,0x681a,0x23e8,0x58d0,0x2800,0xd118,0x22a0,0,0,0x0052,0,0,0x2184]);
    lit(p-12,3,pool,0x03001000);lit(p+2,1,pool+4,ROM+src);lit(p+4,0,pool+8,dst);
    bl(p+8,v);bl(p+50,v+16);h(p+54,0xe7e9);h(v+16,0x4770);
    seq(c,[0,0x881a,0x2a9f,0xd806,0x881a,0,0x0052,0x5ad2,0x23a0,0x04db,0x801a,0x4770]);
    lit(c,3,cp,0x04000006);lit(c+10,3,cp+4,dst);
    w(v,0xe7fd4778);w(v+4,0xe51ff004);w(v+8,arm+164);
    copy.forEach((n,i)=>w(bank+4*i,n));
    const colors=Array.from({length:160},(_,i)=>i===159?0x7fff:0x400+(i*43)%0x7100);
    colors.forEach((n,i)=>h(src+2*i,n));
    h(src+320,0xfedc); // outside proved source extent
    const banks=[{source:ROM+bank,dest:arm,bytes:4*copy.length,
        instructions:copy.map((_,i)=>({offset:4*i,thumb:false,width:4}))}];
    const plan=prep(b,banks);
    assert.deepEqual(plan.plans.filter(x=>x.kind==="scanline-bgr555"),
        [{kind:"scanline-bgr555",caller:ROM+p,arm:arm+168,source:ROM+src,destination:dst,
          consumer:ROM+c,samples:160}]);
    const {guard,assignment}=plan.armSites.get(arm+168);
    const P={NO_CARTRIDGE:true,ROM_LENGTH:b.length},g={cond:n=>n===10};
    const match=new Function("Program","g","R",`return ${guard}`);
    const apply=new Function("R",assignment.replace("String _scanBgr","const _scanBgr")
        .replace("_scanBgr.charAt","_scanBgr.charCodeAt"));
    const R=Array(16).fill(0);
    const setup=i=>{R[14]=(ROM+p+12)|1;R[0]=dst+i;R[1]=ROM+src+i;R[2]=318-i;};
    for(let i=0;i<320;i+=2){
        setup(i);assert(match(P,g,R));apply(R);assert.equal(R[3],colors[i>>>1]);
        assert.equal(R[1],ROM+src+i+2);assert.equal(R[0],dst+i);assert.equal(R[2],318-i);
    }
    setup(319);assert(!match(P,g,R));setup(320);assert(!match(P,g,R));
    setup(0);assert(!match({...P,NO_CARTRIDGE:false},g,R));assert(!match(P,{cond:()=>false},R));
    for(const r of [0,2,14]){setup(0);R[r]+=2;assert(!match(P,g,R));}
    for(const [q,n,word] of [[c+4,0x2aa0,false],[cp,0x04000004,true],[cp+4,dst+4,true],
        [pool+8,0x05000000,true],[pool+4,0x02001000,true],[p+54,0xe7e8,false],
        [src+318,0x8000,false],[v+8,arm+168,true]]){
        const bad=Buffer.from(b);
        if(word)bad.writeUInt32LE(n,q);else bad.writeUInt16LE(n,q);
        assert(!prep(bad,banks).plans.some(x=>x.kind==="scanline-bgr555"),q.toString(16));
    }
}
console.log("PASS relocated 160-sample palette producer + VCOUNT consumer, exact load and guard negatives");

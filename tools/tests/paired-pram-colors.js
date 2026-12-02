"use strict";
const assert=require("node:assert/strict"),prep=require("../bgr555-partial-palette").partialBgr555;
const COPY=require("../bounded-scalar-fields").armReferenceCopyBody();
const ROM=0x08000000,p=0x500,v=0x900,src=0x1200,arm=0x03002000,bank=0x1800,settings=0x03001000;
const b=Buffer.alloc(0x2200),h=(a,x)=>b.writeUInt16LE(x,a),w=(a,x)=>b.writeUInt32LE(x>>>0,a);
const seq=(a,x)=>x.forEach((n,i)=>h(a+2*i,n));
const lit=(a,r,q,x)=>{h(a,0x4800|r<<8|((q-((a+4)&~3))/4));w(q,x);};
COPY.forEach((x,i)=>w(bank+4*i,x));
lit(p-84,5,p+0x100,settings);
seq(p,[0x2734,0x2614,0x682b,0x5dd9,0x4249,0,0x4031,0x310a,0x1861,0x220a]);
lit(p+10,4,p+0x104,ROM+src);
const cases=[[22,10,0x050001e0,[0x220a]],[42,10,0x050003e0,[0x682b,0x5dd9,0x4249,0x4031,0x310a,0x1861,0x220a]],
    [60,0,0x050001c0,[0x682b,0x5dd9,0x4249,0x4031,0x1861,0x220a]],
    [78,0,0x050003c0,[0x682b,0x5ddb,0x425b,0x401e,0x19a1,0x220a]]];
for(const [i,[at,,dst,ops]] of cases.entries()){
    seq(p+at-2-ops.length*2,ops);lit(p+at-2,0,p+0x108+i*4,dst);
    const d=(v-p-at-4)>>1;seq(p+at,[0xf000|((d>>11)&2047),0xf800|(d&2047)]);
}
w(v,0xe7fd4778);w(v+4,0xe51ff004);w(v+8,arm+164);
for(let j=0;j<20;j++)h(src+2*j,j%5<2?0:j*327);
const banks=[{source:ROM+bank,dest:arm,bytes:4*COPY.length,instructions:COPY.map((_,i)=>({offset:4*i,thumb:false,width:4}))}];
const plan=prep(b,banks);assert.equal(plan.plans[0]?.calls,4);
const {guard,assignment}=plan.armSites.get(arm+168);
const match=new Function("Program","g","R",`return ${guard};`);
const apply=new Function("R",assignment.replace("String _bpc","const _bpc").replace("int _pc","const _pc").replace(/_bpc\.charAt/g,"_bpc.charCodeAt"));
for(const [at,part,dst] of cases)for(const field of [0,1,13,28]){
    const g={cond:()=>true,rw:a=>{assert.equal(a,settings);return 0x02000000;},
        rb:a=>{assert.equal(a,0x02000034);return field;}};
    const R=Array(16).fill(0);R[4]=ROM+src;R[5]=settings;R[14]=(ROM+p+at+4)|1;
    for(let i=0;i<10;i+=2){
        R[0]=dst+i;R[1]=ROM+src+part+((-field)&20)+i;R[2]=8-i;
        assert(match({NO_CARTRIDGE:true},g,R));const old=R[1];
        apply(R);assert.equal(R[3],b.readUInt16LE(old-ROM));assert.equal(R[1],old+2);
    }
}
const bad=Buffer.from(b);bad.writeUInt16LE(0x8000,src+4);
assert.equal(prep(bad,banks).plans.length,0);
console.log("PASS four palette-copy lanes for every masked selection, preserving exact halfwords");

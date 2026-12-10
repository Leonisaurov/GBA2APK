"use strict";
const assert=require("node:assert/strict"),prep=require("../bgr555-partial-palette").partialBgr555;
const COPY=require("../bounded-scalar-fields").armReferenceCopyBody();
const ROM=0x08000000,base=0x1800,copy=0x2200,arm=0x03001300,p=0x600,v=0x800;
const callers=[[46,8,8,0,[0x2308,0x4699,0x0030,0x44a9,0x2208,0x4649,0x3008]],
    [60,8,8,512,[0x2382,0x009b,0x2208,0x4649,0x18f0]],
    [86,32,0,0,[0x2220,0x0029,0x0030]],[98,32,0,512,[0x2220,0x0029,0x0038]],
    [146,16,0,0,[0x2210,0x0029,0x0030]],[156,16,0,512,[0x2210,0x0029,0x0038]]];
const b=Buffer.alloc(0x3400);
const h=(a,x)=>b.writeUInt16LE(x,a),w=(a,x)=>b.writeUInt32LE(x>>>0,a);
const seq=(a,x)=>x.forEach((n,i)=>h(a+2*i,n));
const lit=(a,r,q,x)=>{h(a,0x4800|(r<<8)|((q-((a+4)&~3))/4));w(q,x);};
COPY.forEach((x,i)=>w(copy+4*i,x));
seq(p-8,[0x2b01,0xd801,0x021b,0x469b,0x465b,0x005d,0,0x26a0,0x469a,0x2400,0,0x4455,0x04f6]);
lit(p+4,3,p+0x100,ROM+base);lit(p+12,7,p+0x104,0x05000200);
seq(p+64,[0x3401,0x3620,0x3520,0x3720,0x2c07,0xdde4,0x2c09,0xddf7]);
seq(p+102,[0x2c10,0xd1eb]);
for(const [at,,,,ops] of callers){
    seq(p+at-2*ops.length,ops);
    const d=(v-p-at-4)>>1;seq(p+at,[0xf000|((d>>11)&2047),0xf800|(d&2047)]);
}
const fixed=[
    [562,4,-10,[0x0164,0x4454,0x0021,0x2220],0x05000100],
    [572,4,-6,[0x2220,0x0021],0x05000300],
    [592,4,-12,[0x445c,0x0064,0x4454,0x0021,0x2220],0x05000100],
    [602,4,-6,[0x0021,0x2220],0x05000300],
    [758,5,-16,[0x021b,0x0121,0x1859,0x0049,0x4451,0x000d,0x2220],0x05000100],
    [768,5,-6,[0x2220,0x0029],0x05000300],
];
for(const [k,[at,,back,ops,dst]] of fixed.entries()){
    seq(p+at+back,ops);lit(p+at-2,0,p+0x400+4*k,dst);
    const d=(v-p-at-4)>>1;seq(p+at,[0xf000|((d>>11)&2047),0xf800|(d&2047)]);
}
w(v,0xe7fd4778);w(v+4,0xe51ff004);w(v+8,arm+164);
for(let i=0;i<512;i++)h(base+2*i,i%16===0?0:(i*271)&0x7fff);
const banks=[{source:ROM+copy,dest:arm,bytes:4*COPY.length,
    instructions:COPY.map((_,i)=>({offset:4*i,thumb:false,width:4}))}];
const plan=prep(b,banks);
assert.equal(plan.plans[0]?.calls,12);
const {guard,assignment}=plan.armSites.get(arm+168);
const g={cond:()=>true},program={NO_CARTRIDGE:true};
const match=new Function("Program","g","R",`return ${guard};`);
const apply=new Function("R",assignment.replace("String _bgr","const _bgr").replace("int _pi","const _pi")
    .replace(/_bgr\.charAt/g,"_bgr.charCodeAt"));
for(const [at,n,part,dst] of callers)for(const bank of [0,256]){
    const R=Array(16).fill(0),row=n===32?480:224;
    R[5]=ROM+base+2*bank+row;R[6]=0x05000000+row;R[7]=R[6]+512;
    R[10]=ROM+base;R[11]=bank;R[14]=(ROM+p+at+4)|1;
    for(let i=0;i<n;i+=2){
        R[1]=R[5]+part+i;R[0]=R[6]+dst+part+i;R[2]=n-2-i;
        assert(match(program,g,R));const expected=b.readUInt16LE(R[1]-ROM);const old=R[1];
        apply(R);assert.equal(R[3],expected);assert.equal(R[1],old+2);
        R[1]=old;R[0]+=2;assert(!match(program,g,R),"wrong palette slice destination");
    }
}
for(const [at,reg,,,dst] of fixed)for(const bank of [0,512]){
    const R=Array(16).fill(0),row=480,off=bank+row;
    R[reg]=ROM+base+off;R[10]=ROM+base;R[14]=(ROM+p+at+4)|1;
    for(let i=0;i<32;i+=2){
        R[1]=ROM+base+off+i;R[0]=dst+i;R[2]=30-i;
        assert(match(program,g,R));const expected=b.readUInt16LE(R[1]-ROM);
        apply(R);assert.equal(R[3],expected);assert.equal(R[1],ROM+base+off+i+2);
    }
    R[reg]=R[1]=ROM+base+1024;R[0]=dst;R[2]=30;
    assert(!match(program,g,R),"unproven third bank is not admitted");
}
const corrupt=Buffer.from(b);corrupt.writeUInt16LE(0x8000,base+32);
assert.equal(prep(corrupt,banks).plans.length,0);
const wrongSpan=Buffer.from(b);wrongSpan.writeUInt16LE(0x2212,p+146-6);
assert.equal(prep(wrongSpan,banks).plans.length,0);
console.log("PASS six relocated BGR555 copy shapes, both preset banks, exact halfwords and rejection");

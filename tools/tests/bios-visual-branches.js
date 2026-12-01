"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),{veneers}=require("../bios-visual-lowering");
const dir=process.argv[2],rom=0x08000000,b=Buffer.alloc(0x700);
const h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
const start=0x220,call=0x22e,wrapper=0x360,src=[0x580,0x5a0],dst=[0x02000030,0x02000050];
const lit=(p,r,pool,value)=>{h(p,0x4800|(r<<8)|((pool-((p+4)&~3))/4));w(pool,value);};
w(0,0xea00007e);b[0xb2]=0x96;
w(0x200,0xe59f0000);w(0x204,0xe12fff10);w(0x208,rom+start+1);
h(start,0x2700); // independently toggled by the harness
h(start+2,0xd002); // BEQ to second arm
lit(start+4,0,0x300,rom+src[0]);lit(start+6,1,0x304,dst[0]);h(start+8,0xe001);
lit(start+10,0,0x308,rom+src[1]);lit(start+12,1,0x30c,dst[1]);
const delta=wrapper-call-4;h(call,0xf000|((delta>>12)&2047));h(call+2,0xf800|((delta>>1)&2047));
h(call+4,0xe7fe);h(wrapper,0xdf11);h(wrapper+2,0x4770);
for(let i=0;i<2;i++){
    w(src[i],0x00000410);w(src[i]+4,i?0x56341200:0x67452300);
    b[src[i]+8]=i?0x78:0x89;
}
const plans=input=>veneers(input).get(2*wrapper+1)?.rows??[];
assert.deepEqual(plans(b).map(({link,plan})=>[link,plan.source,plan.dest]),
    src.map((s,i)=>[rom+call+5,rom+s,dst[i]]));
for(const [at,op] of [[start+4,0x6800],[start+12,0x6809],[start+6,0x6001]]){
    const bad=Buffer.from(b);bad.writeUInt16LE(op,at);
    assert.equal(plans(bad).length,0,"reject a missing producer or invalid second arm");
}
const malformed=Buffer.from(b);malformed[src[0]]=0x30;
assert.equal(plans(malformed).length,0,"reject the complete group if either asset is malformed");
const cross=Buffer.from(b);cross.writeUInt32LE(0x02040000,0x304);
assert.equal(plans(cross).length,0,"reject the complete group if one output exceeds RAM");
const equal=Buffer.from(b);equal.writeUInt32LE(rom+src[0],0x308);equal.writeUInt32LE(dst[0],0x30c);
assert.equal(plans(equal).length,1,"equivalent paths do not duplicate the resource");
for(let i=0;i<2;i++){
    h(start,0x2701-i);fs.writeFileSync(`${dir}/bios-branch-${i}.gba`,b);
    const direct=Buffer.from(b);
    direct.writeUInt16LE(0xdf11,call);direct.writeUInt16LE(0xe7fe,call+2);
    direct.fill(0,wrapper,wrapper+4);
    fs.writeFileSync(`${dir}/bios-direct-branch-${i}.gba`,direct);
    if(i===0){
        const bad=Buffer.from(direct);bad[src[0]]=0x30;
        fs.writeFileSync(`${dir}/bios-direct-incomplete.gba`,bad);
    }
}

"use strict";
const fs=require("node:fs");
const dir=process.argv[2],ROM=0x08000000;
// All six fixtures express the same input-to-RAM contract. Vary absolute
// placement, ARM/Thumb entry alignment, register allocation and dead data;
// there are no title signatures, ROM-derived addresses or seeded profiles.
for(let i=0;i<6;i++){
    const b=Buffer.alloc(0x1200),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const a=0x200+0x10*i,t=0x400+0x88*i+2*(i&1),lit=(t+48+3)&~3,sub=t+34,
        dst=0x02001000+0x130*i,down=43+7*i,up=111-9*i,base=[1,4,6][i%3],out=[2,5,3][i%3],
        scratch=[12,3,5][i%3];
    for(let p=0xb00;p<b.length;p++)b[p]=(p*7+i*53+(p>>>5))&255;
    w(0,0xea000000|((a-8)>>2));b[0xb2]=0x96;
    w(a,0xe59f0000|scratch<<12);w(a+4,0xe12fff10|scratch);w(a+8,ROM+t+1);
    const ldr=(p,r,lp)=>h(p,0x4800|r<<8|((lp-((p+4)&~3))>>2));
    const jump=(p,to)=>h(p,0xe000|(((to-p-4)>>1)&2047));
    const branch=(p,to,cond)=>h(p,0xd000|cond<<8|(((to-p-4)>>1)&255));
    const call=(p,to)=>{const n=to-p-4;h(p,0xf000|((n>>12)&2047));h(p+2,0xf800|((n>>1)&2047));};
    ldr(t,base,lit);ldr(t+2,out,lit+4);w(lit,0x04000130);w(lit+4,dst);
    h(t+4,0x8800|(base<<3)); // LDRH r0,[key pointer]
    h(t+6,0x0840);          // LSRS r0,r0,#1: carry reflects released A.
    branch(t+8,t+18,2);
    call(t+10,sub);jump(t+14,t+22);
    h(t+16,i&1?0x46c0:0x46db); // Unreachable layout variation.
    h(t+18,0x2700|up);jump(t+20,t+22);
    h(t+22,0x6000|(out<<3)|7);jump(t+24,t+4);
    h(sub,0x2700|down);h(sub+2,0x4770);
    fs.writeFileSync(`${dir}/layout-${i}.gba`,b);
    fs.writeFileSync(`${dir}/layout-${i}.expect`,[dst,up,down].join(" ")+"\n");
}
